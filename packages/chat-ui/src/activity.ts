import type { PortableChatStreamEvent } from "@jeremie/chat-core";

/** Run lifecycle evidence, not a guess from a tool result or transport idleness. */
export type ChatActivityRunStatus = "running" | "completed" | "failed" | "cancelled" | "unknown";
/** Interrupted/unknown do not assert that a business tool failed or was undone. */
export type ChatActivityStatus = "running" | "pending" | "completed" | "failed" | "denied" | "interrupted" | "unknown";
export type ChatActivityKind = "tool" | "activity";
export type ChatActivityWarning = "invalid_item" | "identity_conflict" | "orphan_event" | "terminal_conflict" | "item_limit" | "presentation_failed" | "invalid_presentation" | "invalid_timing";

/** The only text allowed into the rendered DTO. Supplied by reviewed application policy. */
export type ChatActivityPresentation = { label?: string; summary?: string; details?: string };
/** Temporary selector context. Payloads never enter the default DTO or logs. Selectors must be pure. */
export type ChatActivitySelectionContext = {
  readonly id: string;
  readonly kind: ChatActivityKind;
  readonly technicalName: string;
  readonly status: ChatActivityStatus;
  readonly input?: unknown;
  readonly update?: unknown;
  readonly output?: unknown;
  readonly message?: unknown;
  readonly error?: unknown;
};
export type ChatActivityProjectionOptions = {
  /** Server/application-owned execution identity; never mix runs with reused call IDs. */
  runId: string;
  /** Required evidence for live vs historical unresolved calls; unknown by default. */
  runStatus?: ChatActivityRunStatus;
  maxItems?: number;
  /** Reviewed allowlist projection, not JSON.stringify of args/results. Errors stay opaque. */
  selectPresentation?: (context: ChatActivitySelectionContext) => ChatActivityPresentation | undefined;
  /** Optional trusted execution timestamps in milliseconds; never browser arrival times. */
  selectTiming?: (context: ChatActivitySelectionContext) => { startedAt: number; endedAt: number } | undefined;
};
export type ChatActivityItem = {
  readonly key: string;
  readonly id: string;
  readonly kind: ChatActivityKind;
  readonly technicalName: string;
  readonly label: string;
  readonly status: ChatActivityStatus;
  readonly summary?: string;
  readonly details?: string;
  readonly durationMs?: number;
};
export type ChatActivitySnapshot = {
  readonly runId: string;
  readonly runStatus: ChatActivityRunStatus;
  readonly items: readonly ChatActivityItem[];
  readonly warnings: readonly ChatActivityWarning[];
};
/** Structural AI SDK 7 input: no AI SDK runtime/peer is required by this optional UI package. */
export type ChatActivityUIMessage = { readonly id: string; readonly role: string; readonly parts: readonly unknown[] };

type Row = ChatActivitySelectionContext & { status: ChatActivityStatus };
const runStatuses = ["running", "completed", "failed", "cancelled", "unknown"];
const terminal = (s: ChatActivityStatus) => ["completed", "failed", "denied"].includes(s);
const text = (v: unknown, limit: number): v is string => typeof v === "string" && v.trim().length > 0 && v.length <= limit && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(v);
const identity = (v: unknown): v is string => text(v, 200) && !/[\r\n\t]/u.test(v);
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

function builder(options: ChatActivityProjectionOptions) {
  if (!identity(options.runId) || options.runStatus !== undefined && !runStatuses.includes(options.runStatus)
    || options.maxItems !== undefined && (!Number.isSafeInteger(options.maxItems) || options.maxItems < 1 || options.maxItems > 1000)) throw new TypeError("Invalid activity configuration");
  const rows = new Map<string, Row>(), warnings = new Set<ChatActivityWarning>();
  let runStatus: ChatActivityRunStatus = options.runStatus ?? "unknown";
  let closed = false;
  const warn = (code: ChatActivityWarning) => { warnings.add(code); };
  function upsert(row: Row, mode: "start" | "update" | "end" | "snapshot") {
    if (!identity(row.id) || !identity(row.technicalName)) { warn("invalid_item"); return; }
    const key = JSON.stringify([row.kind, row.id]);
    const old = rows.get(key);
    if (old && old.technicalName !== row.technicalName) { warn("identity_conflict"); return; }
    if (row.kind === "tool" && old && terminal(old.status)) {
      if (terminal(row.status) && row.status !== old.status) warn("terminal_conflict");
      return; // Retransmitted start/update cannot reopen a completed call.
    }
    if (!old && mode === "update") { warn("orphan_event"); return; }
    if (!old && mode === "end") warn("orphan_event");
    if (!old && rows.size >= (options.maxItems ?? 200)) { warn("item_limit"); return; }
    // Activities are persistent latest-state nodes (e.g. Pi retry status), not invented retry episodes.
    rows.set(key, { ...old, ...row });
  }
  function end(status: ChatActivityRunStatus) { if (!closed) { runStatus = status; closed = true; } }
  function finish(): ChatActivitySnapshot {
    const items = [...rows.values()].map(row => {
      let status = row.status;
      if (!terminal(status) && runStatus !== "running") status = runStatus === "cancelled" || runStatus === "failed" ? "interrupted" : "unknown";
      const context = Object.freeze({ ...row, status });
      let selected: ChatActivityPresentation | undefined;
      try { selected = options.selectPresentation?.(context); } catch { warn("presentation_failed"); }
      const field = (key: keyof ChatActivityPresentation, limit: number): string | undefined => {
        try {
          const value = selected?.[key];
          if (value === undefined) return;
          if (!text(value, limit)) { warn("invalid_presentation"); return; }
          return value;
        } catch { warn("presentation_failed"); return; }
      };
      const label = field("label", 200) ?? row.technicalName;
      const summary = field("summary", 1000), details = field("details", 4000);
      let durationMs: number | undefined;
      if ((status === "completed" || status === "failed") && options.selectTiming) {
        try {
          const timing = options.selectTiming(context);
          if (timing) {
            if (Number.isFinite(timing.startedAt) && Number.isFinite(timing.endedAt) && timing.startedAt >= 0 && timing.endedAt >= timing.startedAt && timing.endedAt - timing.startedAt <= Number.MAX_SAFE_INTEGER) durationMs = timing.endedAt - timing.startedAt;
            else warn("invalid_timing");
          }
        } catch { warn("invalid_timing"); }
      }
      return Object.freeze({ key: JSON.stringify([options.runId, row.kind, row.id]), id: row.id, kind: row.kind,
        technicalName: row.technicalName, label, status,
        ...(summary !== undefined ? { summary } : {}),
        ...(details !== undefined ? { details } : {}),
        ...(durationMs !== undefined ? { durationMs } : {}) });
    });
    return Object.freeze({ runId: options.runId, runStatus, items: Object.freeze(items), warnings: Object.freeze([...warnings]) });
  }
  return { upsert, end, finish, warn, get closed() { return closed; } };
}

/** Replay an accumulated portable event prefix in observed order. Pure; never executes/replays tools. */
export function projectChatActivityEvents(events: readonly PortableChatStreamEvent[], options: ChatActivityProjectionOptions): ChatActivitySnapshot {
  const b = builder(options);
  for (const e of events) {
    if (b.closed) break;
    if (!object(e)) { b.warn("invalid_item"); continue; }
    switch (e.type) {
      case "tool-start": b.upsert({ kind: "tool", id: e.toolCallId, technicalName: e.toolName, status: "running", ...(e.input !== undefined ? { input: e.input } : {}) }, "start"); break;
      case "tool-update": b.upsert({ kind: "tool", id: e.toolCallId, technicalName: e.toolName, status: "running", ...(e.update !== undefined ? { update: e.update } : {}) }, "update"); break;
      case "tool-end":
        if (typeof e.isError !== "boolean") { b.warn("invalid_item"); break; }
        b.upsert({ kind: "tool", id: e.toolCallId, technicalName: e.toolName, status: e.isError ? "failed" : "completed", output: e.output }, "end"); break;
      case "activity":
        if (!["running", "completed", "failed"].includes(e.status)) { b.warn("invalid_item"); break; }
        b.upsert({ kind: "activity", id: e.activityId, technicalName: e.name, status: e.status, message: e.message }, "snapshot"); break;
      case "finish":
        if (typeof e.cancelled !== "boolean") { b.warn("invalid_item"); break; }
        b.end(e.cancelled ? "cancelled" : e.reason === "error" ? "failed" : "completed"); break;
      case "error": b.end("failed"); break;
      case "text-delta": break;
    }
  }
  return b.finish();
}

/** Read reconciled AI SDK 7 parts without filtering/mutating the original message or requiring AI SDK at runtime. */
export function projectAiSdkChatActivity(message: ChatActivityUIMessage, options: Omit<ChatActivityProjectionOptions, "runId"> & { runId?: string } = {}): ChatActivitySnapshot {
  const b = builder({ ...options, runId: options.runId ?? message.id });
  if (message.role !== "assistant") return b.finish();
  for (const part of message.parts) {
    if (b.closed) break;
    if (!object(part) || typeof part.type !== "string") continue;
    if (part.type === "data-chat-activity") {
      const d = part.data;
      if (!object(d) || !identity(d.activityId) || !identity(d.name) || typeof d.status !== "string" || !["running", "completed", "failed"].includes(d.status)
        || part.id !== undefined && part.id !== d.activityId) { b.warn("invalid_item"); continue; }
      b.upsert({ kind: "activity", id: d.activityId, technicalName: d.name, status: d.status as ChatActivityStatus, message: d.message }, "snapshot");
    } else if (part.type === "data-chat-error") {
      b.end("failed"); // Safe lifecycle marker; do not forward the error payload.
    } else if (part.type === "dynamic-tool" || part.type.startsWith("tool-")) {
      const name = part.type === "dynamic-tool" ? part.toolName : part.type.slice(5);
      if (!identity(name) || !identity(part.toolCallId)) { b.warn("invalid_item"); continue; }
      if (part.state === "output-available" && part.preliminary !== undefined && typeof part.preliminary !== "boolean") { b.warn("invalid_item"); continue; }
      let status: ChatActivityStatus;
      switch (part.state) {
        case "input-streaming": case "input-available": status = "running"; break;
        case "approval-requested": case "approval-responded": status = "pending"; break;
        case "output-available": status = part.preliminary === true ? "running" : "completed"; break;
        case "output-error": status = "failed"; break;
        case "output-denied": status = "denied"; break;
        default: b.warn("invalid_item"); continue;
      }
      b.upsert({ kind: "tool", id: part.toolCallId, technicalName: name, status, input: part.input,
        ...(part.state === "output-available" && part.preliminary === true ? { update: part.output } : part.state === "output-available" ? { output: part.output } : {}),
        ...(part.state === "output-error" ? { error: part.errorText } : {}) }, "snapshot");
    }
    // Text/reasoning/files/unknown extension parts are left untouched, never invented as activity.
  }
  return b.finish();
}
