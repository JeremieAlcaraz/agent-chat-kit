import assert from "node:assert/strict";
import test from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { PortableChatStreamEvent as Event } from "@jeremie/chat-core";
import { ChatActivityFeed, projectChatActivityEvents as project, projectAiSdkChatActivity as ai, type ChatActivityProjectionOptions } from "../dist/index.js";
const options = { runId: "run-a", runStatus: "running" as const };
const start = (id: string, toolName = "lookup"): Event => ({ type: "tool-start", toolCallId: id, toolName });
const end = (id: string, isError = false): Event => ({ type: "tool-end", toolCallId: id, toolName: "lookup", isError });
const canary = "PRIVATE-CANARY-NOT-FOR-DOM";

test("interleaved tools/activity keep first observed order, last state and immutable snapshots", () => {
  const events: Event[] = [start("a"), { type: "activity", activityId: "retry", name: "model-retry", status: "running" }, start("b"),
    { type: "tool-update", toolCallId: "a", toolName: "lookup", update: { count: 2 } }, end("b"), end("a"),
    { type: "activity", activityId: "retry", name: "model-retry", status: "completed" }, { type: "finish", cancelled: false }];
  const before = JSON.stringify(events), s = project(events, options);
  assert.deepEqual(s.items.map(i => i.id), ["a", "retry", "b"]); assert(s.items.every(i => i.status === "completed"));
  assert.equal(s.runStatus, "completed"); assert.equal(JSON.stringify(events), before);
  assert(Object.isFrozen(s) && Object.isFrozen(s.items) && Object.isFrozen(s.items[0]));
  assert(!JSON.stringify(s).includes('"count"'));
});

test("empty updates preserve latest explicit progress; summaries/details require reviewed selection", () => {
  const events: Event[] = [start("a"), { type: "tool-update", toolCallId: "a", toolName: "lookup", update: { count: 2, private: canary } },
    { type: "tool-update", toolCallId: "a", toolName: "lookup" }];
  const selected = project(events, { ...options, selectPresentation: ctx => ({ label: "Search records", summary: `${(ctx.update as { count: number }).count} results`, details: "Only a safe explanation" }) });
  assert.equal(selected.items[0]?.summary, "2 results"); assert(!JSON.stringify(selected).includes(canary));
  const html = renderToStaticMarkup(h(ChatActivityFeed, { snapshot: selected }));
  assert.match(html, /Search records/); assert.match(html, /lookup/); assert.match(html, /<details/); assert(!html.includes(canary));
});

test("duplicates and stale updates cannot reopen terminal calls or duplicate identities", () => {
  const s = project([start("a"), start("a"), end("a"), start("a"), { type: "tool-update", toolCallId: "a", toolName: "lookup", update: canary }, end("a", true)], options);
  assert.equal(s.items.length, 1); assert.equal(s.items[0]?.status, "completed"); assert.deepEqual(s.warnings, ["terminal_conflict"]);
  assert.deepEqual(project([start("a"), end("a")], options).items, project([start("a"), start("a"), end("a"), start("a")], options).items);
});

test("caller run identity and kind isolate reused tool/activity IDs", () => {
  const a = project([start("same"), { type: "activity", activityId: "same", name: "retry", status: "running" }], options);
  const b = project([start("same")], { ...options, runId: "run-b" });
  assert.equal(new Set(a.items.map(i => i.key)).size, 2); assert.notEqual(a.items[0]?.key, b.items[0]?.key);
});

test("identity mismatches and orphan updates warn without invented starts; explicit missing-start ends remain evidence", () => {
  const s = project([{ type: "tool-update", toolCallId: "missing", toolName: "lookup", update: canary }, start("a"),
    { type: "tool-end", toolCallId: "a", toolName: "other", isError: false }, end("ended")], options);
  assert.deepEqual(s.items.map(i => i.id), ["a", "ended"]); assert.equal(s.items[0]?.status, "running");
  assert.equal(s.items[1]?.status, "completed"); assert(s.warnings.includes("orphan_event") && s.warnings.includes("identity_conflict"));
});

for (const terminal of [{ type: "finish", cancelled: true }, { type: "error", code: "safe", message: canary, retryable: false }, { type: "finish", cancelled: false }] as Event[]) {
  test(`run ${terminal.type} reconciles unresolved calls honestly and ignores post-terminal events`, () => {
    const s = project([start("ended"), end("ended"), start("open"), terminal, end("open"), start("late")], options);
    assert.equal(s.items.length, 2); assert.equal(s.items[0]?.status, "completed");
    assert.equal(s.items[1]?.status, terminal.type === "finish" && !terminal.cancelled ? "unknown" : "interrupted");
    assert(!JSON.stringify(s).includes(canary));
  });
}

test("explicit error finish is failed; denied calls never gain an invented execution duration", () => {
  const failed = project([start("a"), { type: "finish", cancelled: false, reason: "error" }], options);
  assert.equal(failed.runStatus, "failed"); assert.equal(failed.items[0]?.status, "interrupted");
  let called = false;
  const denied = ai({ id: "m", role: "assistant", parts: [{ type: "tool-lookup", toolCallId: "a", state: "output-denied" }] }, { selectTiming: () => { called = true; return { startedAt: 0, endedAt: 5 }; } });
  assert.equal(denied.items[0]?.durationMs, undefined); assert.equal(called, false);
});

test("unknown historical lifecycle does not pretend unresolved calls are still running", () => {
  assert.equal(project([start("a")], { runId: "history" }).items[0]?.status, "unknown");
});

test("persistent activity nodes may report a new explicit retry while a run is live, but never after run end", () => {
  const events: Event[] = [{ type: "activity", activityId: "retry", name: "retry", status: "completed" }, { type: "activity", activityId: "retry", name: "retry", status: "running" }];
  assert.equal(project(events, options).items[0]?.status, "running");
  assert.equal(project([...events, { type: "finish", cancelled: false }, ...events], options).items[0]?.status, "unknown");
});

test("no duration without trusted completed timestamps; invalid and interrupted timing is omitted", () => {
  assert.equal(project([start("a"), end("a")], options).items[0]?.durationMs, undefined);
  assert.equal(project([start("a"), end("a")], { ...options, selectTiming: () => ({ startedAt: 10, endedAt: 42 }) }).items[0]?.durationMs, 32);
  for (const timing of [{ startedAt: 40, endedAt: 10 }, { startedAt: NaN, endedAt: 1 }, { startedAt: -1, endedAt: 1 }]) {
    const s = project([start("a"), end("a")], { ...options, selectTiming: () => timing });
    assert.equal(s.items[0]?.durationMs, undefined); assert(s.warnings.includes("invalid_timing"));
  }
  let called = false;
  project([start("a"), { type: "finish", cancelled: true }], { ...options, selectTiming: () => { called = true; return { startedAt: 0, endedAt: 1 }; } });
  assert.equal(called, false);
});

test("raw inputs/results/activity/error strings never render by default, including during failures", () => {
  const events: Event[] = [{ type: "tool-start", toolCallId: "a", toolName: "lookup", input: { key: canary } }, { type: "tool-end", toolCallId: "a", toolName: "lookup", isError: true, output: canary },
    { type: "activity", activityId: "x", name: "retry", status: "failed", message: canary }];
  const s = project(events, options); const html = renderToStaticMarkup(h(ChatActivityFeed, { snapshot: s }));
  assert(!JSON.stringify(s).includes(canary)); assert(!html.includes(canary)); assert.match(html, /Failed/);
});

test("selector exceptions, invalid text and timing stay bounded without console or raw exceptions", () => {
  const errors: unknown[] = []; const log = console.error; console.error = (...args) => { errors.push(args); };
  try {
    const s = project([start("a"), end("a")], { ...options, selectPresentation: () => { throw Error(canary); }, selectTiming: () => { throw Error(canary); } });
    assert(!JSON.stringify(s).includes(canary)); assert.equal(errors.length, 0); assert(s.warnings.includes("presentation_failed"));
    const invalid = project([start("a")], { ...options, selectPresentation: () => ({ label: " ", details: "x".repeat(4001) }) });
    assert.equal(invalid.items[0]?.details, undefined); assert.equal(invalid.items[0]?.label, "lookup"); assert(invalid.warnings.includes("invalid_presentation"));
    const getter = project([start("a")], { ...options, selectPresentation: () => ({ get label(): string { throw Error(canary); } }) });
    assert(getter.warnings.includes("presentation_failed"));
  } finally { console.error = log; }
});

test("limits/configuration and malformed events refuse without raw input diagnostics", () => {
  const s = project([start("a"), start("b")], { ...options, maxItems: 1 }); assert.equal(s.items.length, 1); assert(s.warnings.includes("item_limit"));
  for (const invalid of [{ runId: "" }, { runId: "x", maxItems: 0 }, { runId: "x", runStatus: "bad" }]) assert.throws(() => project([], invalid as ChatActivityProjectionOptions), /Invalid activity configuration/);
  const bad = project([{ type: "tool-start", toolCallId: "bad\nname", toolName: canary }] as Event[], options); assert.equal(bad.items.length, 0);
});

test("AI SDK reconciled preliminary output is not completion; static tools and safe data parts keep order", () => {
  const message = { id: "m", role: "assistant", parts: [{ type: "text", text: canary }, { type: "reasoning", text: canary },
    { type: "dynamic-tool", toolCallId: "a", toolName: "lookup", state: "output-available", preliminary: true, output: canary },
    { type: "data-chat-activity", id: "retry", data: { activityId: "retry", name: "model-retry", status: "completed", message: canary } },
    { type: "tool-count", toolCallId: "b", state: "output-available", output: { value: 2 } }] };
  const before = JSON.stringify(message), s = ai(message, { runStatus: "running" });
  assert.deepEqual(s.items.map(i => i.id), ["a", "retry", "b"]); assert.deepEqual(s.items.map(i => i.status), ["running", "completed", "completed"]);
  assert.equal(JSON.stringify(message), before); assert(!JSON.stringify(s).includes(canary));
  const final = structuredClone(message); (final.parts[2] as { preliminary?: boolean }).preliminary = false;
  assert.equal(ai(final).items[0]?.status, "completed");
});

test("AI approvals remain read-only pending/denied, not fake execution or confirmation controls", () => {
  for (const [state, status] of [["approval-requested", "pending"], ["approval-responded", "pending"], ["output-denied", "denied"], ["output-error", "failed"]]) {
    const s = ai({ id: "m", role: "assistant", parts: [{ type: "tool-lookup", toolCallId: "a", state, errorText: canary, approval: { signature: canary } }] }, { runStatus: "running" });
    assert.equal(s.items[0]?.status, status); const html = renderToStaticMarkup(h(ChatActivityFeed, { snapshot: s })); assert(!html.includes(canary)); assert(!/<button|<form/.test(html));
  }
});

test("AI duplicate/history snapshots, cancellation and error markers stay honest", () => {
  const part = { type: "dynamic-tool", toolCallId: "a", toolName: "lookup", state: "output-available", preliminary: true, output: canary };
  const s = ai({ id: "m", role: "assistant", parts: [part, part] }, { runStatus: "cancelled" });
  assert.equal(s.items.length, 1); assert.equal(s.items[0]?.status, "interrupted");
  assert.deepEqual(ai({ id: "m", role: "assistant", parts: [part] }), ai({ id: "m", role: "assistant", parts: [part, part] }));
  assert.equal(ai({ id: "m", role: "user", parts: [part] }).items.length, 0);
  const failed = ai({ id: "m", role: "assistant", parts: [part, { type: "data-chat-error", data: { message: canary } }] });
  assert.equal(failed.runStatus, "failed"); assert.equal(failed.items[0]?.status, "interrupted"); assert(!JSON.stringify(failed).includes(canary));
});

test("malformed AI activity/flags and unknown parts do not fabricate tools or leak data", () => {
  const s = ai({ id: "m", role: "assistant", parts: [{ type: "data-secret", data: canary }, { type: "data-chat-activity", id: "wrong", data: { activityId: "x", name: "x", status: "running" } },
    { type: "tool-lookup", toolCallId: "a", state: "output-available", preliminary: "true", output: canary }] });
  assert.equal(s.items.length, 0); assert(s.warnings.includes("invalid_item")); assert(!JSON.stringify(s).includes(canary));
});

test("feed displays safe literal summaries, localized states/details and no injected markup", () => {
  const snapshot = project([start("a"), end("a")], { ...options, selectPresentation: () => ({ label: "Recherche", summary: "<img src=x onerror=alert(1)>", details: "<script>nothing()</script>" }) });
  const html = renderToStaticMarkup(h(ChatActivityFeed, { snapshot, theme: "dark", statusLabels: { completed: "Terminé" }, detailsLabel: "Détails" }));
  assert.match(html, /Recherche/); assert.match(html, /lookup/); assert.match(html, /Terminé/); assert.match(html, /Détails/); assert.match(html, /&lt;script&gt;/); assert(!/<img|<script/.test(html));
});
