import assert from "node:assert/strict";
import test from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ChatProposal, ChatProposalStatus } from "@jeremie/chat-actions";
import { ChatActionCard, projectChatActionProposal as project } from "../dist/index.js";
const canary = "PRIVATE-SDK45-CANARY";
const proposal = (status: ChatProposalStatus = "proposed"): ChatProposal => ({ id: "proposal-a", version: 1,
  actionId: "save_note", actionVersion: 1, status, scope: { actorId: canary, resourceId: canary, conversationId: canary },
  input: { secret: canary }, review: { revision: canary, before: canary, after: canary }, expiresAt: 1, output: { secret: canary } });
const opts = { scopeId: "owned-conversation" };
const selected = { ...opts, selectPresentation: () => ({ title: "Save a note", summary: "Reviewed change only", changes: [{ label: "Note", before: "", after: "Fictional note" }], result: "Saved", details: "Reviewed details" }) };

test("default projection is immutable, payload-free and not reviewable without a safe preview", () => {
  const p = proposal(), original = structuredClone(p), s = project(p, opts);
  assert.equal(s.status, "pending"); assert.equal(s.reviewable, false);
  assert(!JSON.stringify(s).includes(canary)); assert(Object.isFrozen(s) && Object.isFrozen(s.changes));
  assert.deepEqual(p, original); assert.equal(s.result, undefined);
  const html = renderToStaticMarkup(h(ChatActionCard, { snapshot: s, interactive: true, onConfirm() {} }));
  assert(!html.includes(canary)); assert.match(html, /disabled/); assert.match(html, /reviewed summary/);
});

test("scope, proposal version and action version isolate identities without exposing server scope", () => {
  const p = proposal(); const a = project(p, selected);
  assert.notEqual(a.key, project(p, { ...selected, scopeId: "other" }).key);
  assert.notEqual(a.key, project({ ...p, version: 2 }, selected).key);
  assert.notEqual(a.key, project({ ...p, actionVersion: 2 }, selected).key);
  assert.equal(project(p, selected).key, a.key);
});

for (const status of ["proposed", "applying", "applied", "rejected", "stale", "expired", "uncertain"] as const) {
  test(`explicit server ${status} is preserved without inferring success from a result field`, () => {
    const s = project(proposal(status), selected);
    assert.equal(s.status, status === "proposed" ? "pending" : status);
    assert.equal(s.result, status === "applied" ? "Saved" : undefined);
    const html = renderToStaticMarkup(h(ChatActionCard, { snapshot: s, interactive: true, onConfirm() {}, onReject() {} }));
    if (status !== "proposed") assert(!html.includes('aria-label="Confirm:'));
  });
}

test("no browser clock invents expiry; known refusal codes disable confirmation without raw error text", () => {
  assert.equal(project(proposal(), selected).status, "pending"); // expiresAt alone is not a browser-authoritative status.
  for (const errorCode of ["forbidden", "conflict", "not_found", "invalid_proposal", "unavailable", "expired", "stale", "uncertain"] as const) {
    const s = project(proposal(), { ...selected, errorCode });
    assert.equal(s.result, undefined);
    assert.equal(s.status, ["expired", "stale", "uncertain"].includes(errorCode) ? errorCode : "error");
    assert(!renderToStaticMarkup(h(ChatActionCard, { snapshot: s, interactive: true })).includes('aria-label="Confirm:'));
  }
});

test("history renders no mutation controls and never invokes callbacks during SSR", () => {
  let called = 0;
  const html = renderToStaticMarkup(h(ChatActionCard, { snapshot: project(proposal(), selected), onConfirm() { called++; }, onReject() { called++; } }));
  assert.equal(called, 0); assert(!html.includes("<button")); assert.match(html, /Read-only history/);
});

test("safe previews render literal changes, localizable labels and scoped native details", () => {
  const s = project(proposal("applied"), { ...selected, selectPresentation: () => ({ title: "<script>canary()</script>", summary: "<img src=x>",
    changes: [{ label: "Note", before: "", after: "<svg onload=canary()>" }, { label: "Optional", after: "Available" }], result: "<b>Applied</b>", details: "<iframe>" }) });
  const html = renderToStaticMarkup(h(ChatActionCard, { snapshot: s, theme: "dark", beforeLabel: "Avant", afterLabel: "Après", unavailableLabel: "Non fourni", detailsLabel: "Détails", statusLabels: { applied: "Appliqué" } }));
  assert(!/<script|<img|<svg|<iframe|<b>/.test(html)); assert.match(html, /&lt;script&gt;/);
  for (const label of ["Avant", "Après", "Non fourni", "Détails", "Appliqué"]) assert(html.includes(label));
  assert.equal(s.changes[0]?.before, ""); assert(Object.isFrozen(s.changes[0]));
});

test("selector failures/getters/invalid fields remain fixed diagnostics, with no console leakage", () => {
  const errors: unknown[] = [], original = console.error; console.error = (...args) => { errors.push(args); };
  try {
    const s = project(proposal(), { ...opts, selectPresentation: () => { throw Error(canary); } });
    assert.deepEqual(s.warnings, ["presentation_failed"]); assert(!JSON.stringify(s).includes(canary));
    const getter = project(proposal(), { ...opts, selectPresentation: () => ({ get title(): string { throw Error(canary); }, summary: "Valid", details: "x".repeat(4001) }) });
    assert(getter.warnings.includes("presentation_failed") && getter.warnings.includes("invalid_presentation")); assert.equal(getter.reviewable, false);
    assert.equal(errors.length, 0);
  } finally { console.error = original; }
});

test("oversized/invalid change previews are bounded and cannot enable confirmation", () => {
  const s = project(proposal(), { ...opts, selectPresentation: () => ({ summary: "Valid", changes: Array.from({ length: 21 }, () => ({ label: "Note", before: "Old", after: "New" })) }) });
  assert.equal(s.changes.length, 20); assert.equal(s.reviewable, false); assert(s.warnings.includes("change_limit"));
  const invalid = project(proposal(), { ...opts, selectPresentation: () => ({ changes: [{ label: "x", after: "\u0000" }] }) });
  assert.equal(invalid.changes.length, 0); assert.equal(invalid.reviewable, false);
});

test("invalid identity, version/status and unrecognized error code fail without raw diagnostics", () => {
  for (const p of [{ ...proposal(), id: "" }, { ...proposal(), version: 0 }, { ...proposal(), actionVersion: NaN }, { ...proposal(), status: "invented" }]) {
    assert.throws(() => project(p as ChatProposal, opts), /^TypeError: Invalid action proposal configuration$/);
  }
  assert.throws(() => project(proposal(), { scopeId: "" }));
});
