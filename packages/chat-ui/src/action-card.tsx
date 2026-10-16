"use client";

import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import type { ChatUiStyle, ChatUiTheme } from "./index.js";
import type { ChatActionCardSnapshot, ChatActionCardStatus } from "./actions.js";

/** Address/version only. The consumer must authenticate and reload canonical proposal data server-side. */
export type ChatActionCardRequest = Readonly<Pick<ChatActionCardSnapshot, "scopeId" | "id" | "version" | "actionId" | "actionVersion">>;
export type ChatActionCardCallback = (request: ChatActionCardRequest) => void | Promise<void>;
export type ChatActionCardProps = {
  snapshot: ChatActionCardSnapshot;
  /** Explicit live-view opt-in; historical/rendered model text is never authorization. Default false. */
  interactive?: boolean;
  /** Update snapshot from the actual server response. Resolving a callback alone never means applied. */
  onConfirm?: ChatActionCardCallback;
  onReject?: ChatActionCardCallback;
  /** Read/reconcile only. Must not resend the original mutation. */
  onCheckStatus?: ChatActionCardCallback;
  theme?: ChatUiTheme; style?: ChatUiStyle; className?: string; lang?: string;
  confirmLabel?: string; rejectLabel?: string; checkStatusLabel?: string; detailsLabel?: string;
  beforeLabel?: string; afterLabel?: string; unavailableLabel?: string; resultLabel?: string;
  readOnlyLabel?: string; missingPreviewLabel?: string; warningLabel?: string;
  confirmingLabel?: string; rejectingLabel?: string; checkingLabel?: string;
  uncertainLabel?: string; checkFailedLabel?: string;
  statusLabels?: Partial<Record<ChatActionCardStatus, string>>;
};
const labels: Record<ChatActionCardStatus, string> = {
  pending: "Awaiting your review", applying: "Application in progress", applied: "Applied", rejected: "Rejected",
  expired: "Expired", stale: "Review out of date", uncertain: "Outcome not verified", error: "Request refused or unavailable",
};

/** Controlled presentation only; local guards are not a durable/idempotent authorization mechanism. */
export function ChatActionCard({ snapshot, interactive = false, onConfirm, onReject, onCheckStatus,
  theme = "inherit", style, className, lang, confirmLabel = "Confirm", rejectLabel = "Reject", checkStatusLabel = "Check status",
  detailsLabel = "Details", beforeLabel = "Before", afterLabel = "After", unavailableLabel = "Not provided", resultLabel = "Result",
  readOnlyLabel = "Read-only history. No action will run automatically.", missingPreviewLabel = "A reviewed summary or change preview is required before confirmation.",
  warningLabel = "Some proposal presentation could not be reconstructed.", confirmingLabel = "Confirmation requested…", rejectingLabel = "Rejection requested…", checkingLabel = "Checking status…",
  uncertainLabel = "Do not resend this action. Check its server status or reconcile it before proceeding.", checkFailedLabel = "Status could not be verified. No action was resent.", statusLabels,
}: ChatActionCardProps): ReactElement {
  const heading = useId();
  const mounted = useRef(true), running = useRef(false), attempted = useRef(new Set<string>());
  const [blockedKeys, setBlockedKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [operation, setOperation] = useState<{ key: string; action: "confirm" | "reject" | "status"; running: boolean; failed: boolean }>();
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  // A new scope/version never receives an old request's presentation or callback result.
  // An outstanding request still locks this mounted instance until it settles.
  const busy = operation?.running === true;
  const blocked = snapshot.status === "pending" && blockedKeys.has(snapshot.key) && !busy;
  const effectiveStatus = blocked ? "uncertain" : snapshot.status;
  const checkingFailed = operation?.key === snapshot.key && operation.action === "status" && operation.failed;
  const canMutate = interactive && snapshot.reviewable && snapshot.status === "pending" && !blocked && !busy;

  async function invoke(action: "confirm" | "reject" | "status") {
    if (running.current) return;
    const callback = action === "confirm" ? onConfirm : action === "reject" ? onReject : onCheckStatus;
    if (!callback || action !== "status" && (!canMutate || attempted.current.has(snapshot.key))) return;
    running.current = true;
    if (action !== "status") {
      attempted.current.add(snapshot.key);
      setBlockedKeys(new Set(attempted.current));
    }
    const key = snapshot.key;
    setOperation({ key, action, running: true, failed: false });
    const request = Object.freeze({ scopeId: snapshot.scopeId, id: snapshot.id, version: snapshot.version,
      actionId: snapshot.actionId, actionVersion: snapshot.actionVersion });
    let failed = false;
    try { await callback(request); } catch { failed = true; } // Never leak exceptions or infer rollback/no effect.
    finally {
      running.current = false;
      if (mounted.current) setOperation({ key, action, running: false, failed });
    }
  }

  return <section className={["chat-ui", "chat-ui-action-card", className].filter(Boolean).join(" ")}
    data-theme={theme === "inherit" ? undefined : theme} data-status={effectiveStatus} style={style} lang={lang} aria-labelledby={heading}>
    <header className="chat-ui-action-header"><h3 id={heading}>{snapshot.title}</h3>
      {snapshot.title !== snapshot.actionId && <code>{snapshot.actionId}</code>}
    </header>
    <div className="chat-ui-action-status" role="status" aria-live="polite" aria-atomic="true">
      <strong>{statusLabels?.[effectiveStatus] ?? labels[effectiveStatus]}</strong>
      {busy && operation?.key === snapshot.key && <span> · {operation.action === "confirm" ? confirmingLabel : operation.action === "reject" ? rejectingLabel : checkingLabel}</span>}
      {(effectiveStatus === "uncertain" || effectiveStatus === "applying") && <p>{uncertainLabel}</p>}
      {checkingFailed && <p>{checkFailedLabel}</p>}
    </div>
    {snapshot.summary !== undefined && <p className="chat-ui-action-summary">{snapshot.summary}</p>}
    {snapshot.changes.length > 0 && <dl className="chat-ui-action-changes">{snapshot.changes.map((change, index) => <div className="chat-ui-action-change" key={index}>
      <dt>{change.label}</dt><dd><strong>{beforeLabel}</strong><span>{change.before ?? unavailableLabel}</span></dd>
      <dd><strong>{afterLabel}</strong><span>{change.after ?? unavailableLabel}</span></dd>
    </div>)}</dl>}
    {snapshot.status === "applied" && snapshot.result !== undefined && <div className="chat-ui-action-result"><strong>{resultLabel}</strong><p>{snapshot.result}</p></div>}
    {snapshot.details !== undefined && <details className="chat-ui-action-details"><summary>{detailsLabel}</summary><p>{snapshot.details}</p></details>}
    {snapshot.warnings.length > 0 && <p>{warningLabel}</p>}
    {!interactive && snapshot.status === "pending" && <p className="chat-ui-action-notice">{readOnlyLabel}</p>}
    {interactive && snapshot.status === "pending" && !snapshot.reviewable && <p className="chat-ui-action-notice">{missingPreviewLabel}</p>}
    <div className="chat-ui-action-controls">
      {interactive && snapshot.status === "pending" && <>
        <button type="button" disabled={!canMutate || !onConfirm} onClick={() => { void invoke("confirm"); }} aria-label={`${confirmLabel}: ${snapshot.title}`}>{confirmLabel}</button>
        <button type="button" disabled={!canMutate || !onReject} onClick={() => { void invoke("reject"); }} aria-label={`${rejectLabel}: ${snapshot.title}`}>{rejectLabel}</button>
      </>}
      {onCheckStatus && snapshot.status !== "applied" && snapshot.status !== "rejected" && <button type="button" disabled={busy} onClick={() => { void invoke("status"); }} aria-label={`${checkStatusLabel}: ${snapshot.title}`}>{checkStatusLabel}</button>}
    </div>
  </section>;
}
