"use client";

import type { ReactElement } from "react";
import type { ChatUiStyle, ChatUiTheme } from "./index.js";
import type { ChatActivityItem, ChatActivityRunStatus, ChatActivitySnapshot, ChatActivityStatus } from "./activity.js";

export type ChatActivityFeedProps = {
  snapshot: ChatActivitySnapshot;
  theme?: ChatUiTheme;
  style?: ChatUiStyle;
  className?: string;
  lang?: string;
  label?: string;
  runLabel?: string;
  detailsLabel?: string;
  durationLabel?: string;
  emptyLabel?: string;
  warningLabel?: string;
  statusLabels?: Partial<Record<ChatActivityStatus, string>>;
  runStatusLabels?: Partial<Record<ChatActivityRunStatus, string>>;
};
const statuses: Record<ChatActivityStatus, string> = {
  running: "In progress", pending: "Awaiting authorization", completed: "Completed", failed: "Failed",
  denied: "Not authorized", interrupted: "Result interrupted", unknown: "Result unknown",
};
const runs: Record<ChatActivityRunStatus, string> = { running: "In progress", completed: "Completed", failed: "Failed", cancelled: "Cancelled", unknown: "Unknown" };
const marks: Record<ChatActivityStatus, string> = { running: "●", pending: "○", completed: "✓", failed: "!", denied: "–", interrupted: "–", unknown: "?" };

// Stable component/key: details, focus and selection survive summary/status updates.
function ActivityRow({ item, statusLabel, detailsLabel, durationLabel }: {
  item: ChatActivityItem; statusLabel: string; detailsLabel: string; durationLabel: string;
}): ReactElement {
  return <li className="chat-ui-activity-item" data-status={item.status}>
    <div className="chat-ui-activity-heading">
      <span className="chat-ui-activity-mark" aria-hidden="true">{marks[item.status]}</span>
      <strong>{item.label}</strong>
      {item.label !== item.technicalName && <code className="chat-ui-activity-name">{item.technicalName}</code>}
      <span className="chat-ui-activity-state">{statusLabel}</span>
    </div>
    {item.summary !== undefined && <p className="chat-ui-activity-summary">{item.summary}</p>}
    {item.durationMs !== undefined && <p className="chat-ui-activity-duration">{durationLabel}: {item.durationMs} ms</p>}
    {item.details !== undefined && <details className="chat-ui-activity-details">
      <summary>{detailsLabel}</summary>
      <div className="chat-ui-activity-detail-text">{item.details}</div>
    </details>}
  </li>;
}

/** Read-only activity presentation. No tool, confirmation, retry or navigation callbacks. */
export function ChatActivityFeed({ snapshot, theme = "inherit", style, className, lang,
  label = "Agent and tool activity", runLabel = "Run", detailsLabel = "Details", durationLabel = "Duration",
  emptyLabel = "No activity reported", warningLabel = "Some activity could not be reconstructed.", statusLabels, runStatusLabels,
}: ChatActivityFeedProps): ReactElement {
  return <section className={["chat-ui", "chat-ui-activity", className].filter(Boolean).join(" ")}
    data-theme={theme === "inherit" ? undefined : theme} style={style} lang={lang} aria-label={label}>
    <header className="chat-ui-activity-header"><strong>{label}</strong>
      <span role="status" aria-live="polite" aria-atomic="true">{runLabel}: {runStatusLabels?.[snapshot.runStatus] ?? runs[snapshot.runStatus]}</span>
    </header>
    {snapshot.items.length ? <ol className="chat-ui-activity-list">
      {snapshot.items.map(item => <ActivityRow key={item.key} item={item} statusLabel={statusLabels?.[item.status] ?? statuses[item.status]} detailsLabel={detailsLabel} durationLabel={durationLabel} />)}
    </ol> : <p>{emptyLabel}</p>}
    {snapshot.warnings.length > 0 && <p className="chat-ui-activity-warning">{warningLabel}</p>}
  </section>;
}
