import { useEffect, useState } from "react";
import axe from "axe-core";
import { runBrowserRegressions } from "./browser-regressions.js";
(window as unknown as { sdk43Regressions: typeof runBrowserRegressions }).sdk43Regressions = runBrowserRegressions;
(window as unknown as { sdk43Axe: typeof axe }).sdk43Axe = axe;
import { createRoot } from "react-dom/client";
import { ChatMessage } from "../dist/index.js";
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

function Preview() {
  const [dark, setDark] = useState(false), [length, setLength] = useState(answer.length), [streaming, setStreaming] = useState(false);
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
    </nav>
    <ChatMessage role="user" content="Show **literal user text**, not formatting. <img src=x onerror=alert(1)>" authorLabel="You" theme={dark ? "dark" : "light"} />
    <ChatMessage role="assistant" content={answer.slice(0, length)} isStreaming={streaming} theme={dark ? "dark" : "light"} authorLabel="Mimi" collapsible summaryLabel="Read the response" />
    <ChatMessage role="assistant" content={answer} authorLabel="Bounded-height variant" theme={dark ? "dark" : "light"} style={{ "--chat-ui-max-block-size": "14rem", "--chat-ui-accent": dark ? "#c4b5fd" : "#6d28d9" }} />
    <p id="reference">Local reference target.</p>
  </main>;
}
createRoot(document.getElementById("root")!).render(<Preview />);
