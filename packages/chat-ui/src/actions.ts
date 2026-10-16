import type { ChatProposal, ChatApprovalErrorCode } from "@jeremie/chat-actions";

export type ChatActionCardStatus = "pending" | "applying" | "applied" | "rejected" | "expired" | "stale" | "uncertain" | "error";
export type ChatActionCardWarning = "presentation_failed" | "invalid_presentation" | "change_limit";
/** Reviewed plain text only. Never serialize arbitrary input/review/output into this shape. */
export type ChatActionChange = { readonly label: string; readonly before?: string; readonly after?: string };
export type ChatActionPresentation = { title?: string; summary?: string; changes?: readonly ChatActionChange[]; result?: string; details?: string };
export type ChatActionSelectionContext = Readonly<Pick<ChatProposal, "id" | "version" | "actionId" | "actionVersion" | "status" | "input" | "review" | "output">>;
export type ChatActionProjectionOptions = {
  /** Consumer-owned actor/resource/conversation identity. Not an authorization token. */
  scopeId: string;
  /** A known server refusal code, not an exception/message. Never proves no effect occurred. */
  errorCode?: ChatApprovalErrorCode;
  selectPresentation?: (context: ChatActionSelectionContext) => ChatActionPresentation | undefined;
};
export type ChatActionCardSnapshot = {
  readonly key: string;
  readonly scopeId: string;
  readonly id: string;
  readonly version: number;
  readonly actionId: string;
  readonly actionVersion: number;
  readonly status: ChatActionCardStatus;
  readonly title: string;
  readonly summary?: string;
  readonly changes: readonly ChatActionChange[];
  readonly result?: string;
  readonly details?: string;
  /** A reviewed summary or change preview is required before showing mutation controls. */
  readonly reviewable: boolean;
  readonly warnings: readonly ChatActionCardWarning[];
};
const statuses = ["proposed", "applying", "applied", "rejected", "expired", "stale", "uncertain"];
const codes = ["not_found", "forbidden", "conflict", "expired", "stale", "invalid_proposal", "unavailable", "uncertain"];
const safeText = (v: unknown, max: number, empty = false): v is string => typeof v === "string" && v.length <= max && (empty || v.trim().length > 0) && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(v);
const identity = (v: unknown): v is string => safeText(v, 200) && !/[\r\n\t]/u.test(v);

/** Pure safe DTO projection. No React, browser clock, request, mutation or automatic confirmation. */
export function projectChatActionProposal(proposal: ChatProposal, options: ChatActionProjectionOptions): ChatActionCardSnapshot {
  if (!identity(options.scopeId) || !identity(proposal.id) || !identity(proposal.actionId)
    || !Number.isSafeInteger(proposal.version) || proposal.version < 1 || !Number.isSafeInteger(proposal.actionVersion) || proposal.actionVersion < 1
    || !statuses.includes(proposal.status) || options.errorCode !== undefined && !codes.includes(options.errorCode)) throw new TypeError("Invalid action proposal configuration");
  const warnings = new Set<ChatActionCardWarning>();
  let selected: ChatActionPresentation | undefined;
  try { selected = options.selectPresentation?.(Object.freeze({ id: proposal.id, version: proposal.version, actionId: proposal.actionId,
    actionVersion: proposal.actionVersion, status: proposal.status, input: proposal.input, review: proposal.review, output: proposal.output })); }
  catch { warnings.add("presentation_failed"); }
  const field = (read: () => unknown, max: number, empty = false) => {
    try { const value = read(); if (value === undefined) return; if (safeText(value, max, empty)) return value; warnings.add("invalid_presentation"); }
    catch { warnings.add("presentation_failed"); }
  };
  const title = field(() => selected?.title, 200) ?? proposal.actionId;
  const summary = field(() => selected?.summary, 1000), details = field(() => selected?.details, 4000);
  const changes: ChatActionChange[] = [];
  try {
    const rows = selected?.changes;
    if (rows !== undefined) {
      if (!Array.isArray(rows)) warnings.add("invalid_presentation");
      else {
        if (rows.length > 20) warnings.add("change_limit");
        for (const row of rows.slice(0, 20)) {
          const label = field(() => row?.label, 200);
          const before = field(() => row?.before, 1000, true), after = field(() => row?.after, 1000, true);
          if (!label || before === undefined && after === undefined) { warnings.add("invalid_presentation"); continue; }
          changes.push(Object.freeze({ label, ...(before !== undefined ? { before } : {}), ...(after !== undefined ? { after } : {}) }));
        }
      }
    }
  } catch { warnings.add("presentation_failed"); }
  // A projected result must never make a pending/refused/uncertain effect look applied.
  const status: ChatActionCardStatus = options.errorCode
    ? ["expired", "stale", "uncertain"].includes(options.errorCode) ? options.errorCode as "expired" | "stale" | "uncertain" : "error"
    : proposal.status === "proposed" ? "pending" : proposal.status;
  const result = status === "applied" ? field(() => selected?.result, 2000) : undefined;
  return Object.freeze({ key: JSON.stringify([options.scopeId, proposal.id, proposal.version, proposal.actionId, proposal.actionVersion]),
    scopeId: options.scopeId, id: proposal.id, version: proposal.version, actionId: proposal.actionId, actionVersion: proposal.actionVersion,
    status, title, ...(summary !== undefined ? { summary } : {}), changes: Object.freeze(changes),
    ...(result !== undefined ? { result } : {}), ...(details !== undefined ? { details } : {}),
    reviewable: warnings.size === 0 && (summary !== undefined || changes.length > 0), warnings: Object.freeze([...warnings]) });
}
