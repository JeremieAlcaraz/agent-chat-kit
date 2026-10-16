import { useEffect, useState } from "react";
import axe from "axe-core";
import { runBrowserRegressions } from "./browser-regressions.js";
import { runActionCardRegressions } from "./action-card-browser.js";
(window as unknown as { sdk45Regressions: typeof runActionCardRegressions }).sdk45Regressions = runActionCardRegressions;
(window as unknown as { sdk43Regressions: typeof runBrowserRegressions }).sdk43Regressions = runBrowserRegressions;
(window as unknown as { sdk43Axe: typeof axe }).sdk43Axe = axe;
import { createRoot } from "react-dom/client";
import { ChatMessage, ChatActivityFeed, projectChatActivityEvents, ChatActionCard, projectChatActionProposal } from "../dist/index.js";
import type { ChatProposal } from "@jeremie/chat-actions";
import type { PortableChatStreamEvent } from "@jeremie/chat-core";
import "../dist/styles.css";

const answer = `## A clear, shared answer

Here are **three useful options** for the next step. This is fictional content for browser verification, not business data.

- A readable summary, with *emphasis* where it matters.
- A table that stays inside the message on a narrow screen.
- A code example and a safe [local link](#reference).

| Option | Description | Result |
| --- | --- | --- |
| Alpha | A deliberately wide table cell with enough detail to require scrolling | Ready |
| Beta | Another useful choice, without copying a renderer into every consumer | Review |

\`\`\`ts
const response = { readable: true, frameworkNeutralCore: true, noBusinessMutation: true };
console.log(response);
\`\`\`

> Shared presentation, unchanged application boundaries.

[Unsafe link](javascript:alert%281%29) · ![Image alt only](https://tracking.invalid/pixel)

### A longer explanation

${Array.from({ length: 8 }, (_, i) => `Paragraph ${i + 1}: prose should wrap naturally, retain every word, and remain readable on mobile without horizontal page overflow.`).join("\n\n")}

Reference[^1].

[^1]: A scoped, keyboard-navigable footnote.
`;

function activityPreview(phase: number) {
  const events: PortableChatStreamEvent[] = [
    { type: "tool-start", toolCallId: "lookup", toolName: "lookup_records", input: { secret: "PRIVATE-SDK44-CANARY" } },
    { type: "activity", activityId: "retry", name: "model-retry", status: "running" },
    { type: "tool-start", toolCallId: "count", toolName: "count_records" },
  ];
  if (phase >= 1) events.push({ type: "tool-update", toolCallId: "lookup", toolName: "lookup_records", update: { count: 2 } },
    { type: "tool-end", toolCallId: "count", toolName: "count_records", isError: false },
    { type: "activity", activityId: "retry", name: "model-retry", status: "completed" });
  if (phase >= 2) events.push({ type: "finish", cancelled: true });
  return projectChatActivityEvents(events, { runId: "synthetic-demo-run", runStatus: "running", selectPresentation: item => ({
    label: item.id === "lookup" ? "Search records" : item.id === "count" ? "Count matching records" : "Recover model connection",
    summary: item.id === "lookup" ? phase >= 1 ? "2 results received; final outcome not yet confirmed." : "Searching the fictional catalogue." : undefined,
    details: "Reviewed synthetic detail only. No raw arguments, results or credentials are displayed.",
  }) });
}

function ActionCardFixtures() {
  return <section data-card-preview aria-label="Synthetic action card fixtures" style={{ display: "grid", gap: 16 }}>
    <h2>Action cards · synthetic UI states, no backend or business mutation</h2>
    {(["proposed", "applied", "uncertain", "stale", "rejected"] as const).map(status => {
      const raw: ChatProposal = { id: `fixture-${status}`, version: 1, actionId: "save_note", actionVersion: 1, scope: { actorId: "fixture", resourceId: "fixture", conversationId: "fixture" }, status, input: {}, review: { revision: "1", before: null, after: null }, expiresAt: 1 };
      const snapshot = projectChatActionProposal(raw, { scopeId: "fictional-preview", selectPresentation: () => ({ title: "Proposition de note fictive", summary: "Une modification à relire avant de confirmer.", changes: [{ label: "Préférence", before: "Non renseignée", after: "Aime les livres illustrés" }], result: "Résultat fictif appliqué", details: "Aucune donnée réelle ni écriture serveur dans cette fixture." }) });
      return <ChatActionCard key={status} snapshot={snapshot} interactive={status === "proposed"} onConfirm={async () => {}} onReject={async () => {}} onCheckStatus={async () => {}}
        confirmLabel="Confirmer" rejectLabel="Refuser" checkStatusLabel="Vérifier le statut" beforeLabel="Avant" afterLabel="Après" detailsLabel="Détails" lang="fr" />;
    })}
  </section>;
}

function Preview() {
  const [dark, setDark] = useState(false), [length, setLength] = useState(answer.length), [streaming, setStreaming] = useState(false);
  const [activityPhase, setActivityPhase] = useState(0);
  useEffect(() => {
    if (!streaming) return;
    const timer = setInterval(() => setLength(current => Math.min(answer.length, current + 47)), 35);
    return () => clearInterval(timer);
  }, [streaming]);
  useEffect(() => { if (length === answer.length) setStreaming(false); }, [length]);
  return <main style={{ maxWidth: 850, margin: "0 auto", padding: 16, display: "grid", gap: 16 }}>
    <h1 style={{ marginBottom: 0 }}>Shared chat UI</h1>
    <p style={{ margin: 0 }}>Synthetic rendering and keyboard fixture · no model or business API</p>
    <nav aria-label="Preview controls" style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
      <button onClick={() => setDark(value => !value)}>Toggle theme</button>
      <button onClick={() => { setLength(1); setStreaming(true); }}>Stream response</button>
      <button onClick={() => { setLength(answer.length); setStreaming(false); }}>Complete response</button>
      <button onClick={() => setActivityPhase(value => (value + 1) % 3)}>Advance activity</button>
    </nav>
    <ChatActivityFeed snapshot={activityPreview(activityPhase)} theme={dark ? "dark" : "light"} />
    <ChatMessage role="user" content="Show **literal user text**, not formatting. <img src=x onerror=alert(1)>" authorLabel="You" theme={dark ? "dark" : "light"} />
    <ChatMessage role="assistant" content={answer.slice(0, length)} isStreaming={streaming} theme={dark ? "dark" : "light"} authorLabel="Mimi" collapsible summaryLabel="Read the response" />
    <ChatMessage role="assistant" content={answer} authorLabel="Bounded-height variant" theme={dark ? "dark" : "light"} style={{ "--chat-ui-max-block-size": "14rem", "--chat-ui-accent": dark ? "#c4b5fd" : "#6d28d9" }} />
    <p id="reference">Local reference target.</p>
    <ActionCardFixtures />
  </main>;
}
createRoot(document.getElementById("root")!).render(<Preview />);
