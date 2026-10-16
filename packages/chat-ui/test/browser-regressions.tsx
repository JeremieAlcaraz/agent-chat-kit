import type { ReactElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { ChatMarkdown, ChatMessage, type ChatUiStyle } from "../dist/index.js";

const content = `## Stable heading

[Stable link](https://example.com)

- [x] Read-only task

| Name | Description | Result |
| --- | --- | --- |
| Alpha | Complete table before the next streamed paragraph | Ready |

\`\`\`ts
const longExample = '${"x".repeat(180)}';
\`\`\`

Reference[^1].

[^1]: Stable footnote.
`;
const appended = content + "\n\nA newly streamed paragraph outside the completed table and code block.";
const assert = (condition: unknown, message: string) => { if (!condition) throw new Error(message); };

type Fixture = {
  render: (element: ReactElement) => void;
  node: <T extends HTMLElement = HTMLElement>(selector: string) => T;
};

/** Synthetic browser-only regressions, deliberately excluded from the published tarball. */
export function runBrowserRegressions() {
  const passed: { name: string; detail: unknown }[] = [], failed: { name: string; reason: string }[] = [];
  function check(name: string, run: (fixture: Fixture) => unknown) {
    const host = document.createElement("div");
    host.style.cssText = "width:320px;font-size:16px";
    document.body.append(host);
    const root = createRoot(host);
    const fixture: Fixture = {
      render: element => flushSync(() => root.render(element)),
      node: <T extends HTMLElement>(selector: string): T => {
        const node = host.querySelector<T>(selector); assert(node, `Missing fixture node: ${selector}`); return node!;
      },
    };
    try { passed.push({ name, detail: run(fixture) }); }
    catch (error) { failed.push({ name, reason: error instanceof Error ? error.message : "Unexpected fixture failure" }); }
    finally { flushSync(() => root.unmount()); host.remove(); }
  }

  check("completed table retains DOM, focus and horizontal offset during append", ({ render, node }) => {
    render(<ChatMessage role="assistant" content={content} isStreaming />);
    const table = node(".chat-ui-table-scroll"), originalText = table.textContent;
    assert(table.scrollWidth - table.clientWidth >= 80, "Fixture must genuinely overflow");
    table.focus(); table.scrollLeft = 80;
    render(<ChatMessage role="assistant" content={appended} isStreaming />);
    const current = node(".chat-ui-table-scroll");
    assert(current.textContent === originalText, "Completed table content must remain unchanged");
    assert(current === table && table.isConnected, "Completed table was remounted");
    assert(document.activeElement === table, "Table lost focus");
    assert(table.scrollLeft === 80, "Table offset reset");
    return { sameNode: current === table, focused: document.activeElement === table, scrollLeft: table.scrollLeft };
  });

  check("code retains DOM, focus, offset and text selection during append", ({ render, node }) => {
    render(<ChatMessage role="assistant" content={content} isStreaming />);
    const pre = node("pre"), text = node("pre code").firstChild!;
    pre.focus(); pre.scrollLeft = 120;
    const selection = window.getSelection()!, range = document.createRange();
    range.setStart(text, 0); range.setEnd(text, 5); selection.removeAllRanges(); selection.addRange(range);
    const selected = selection.toString(); assert(selected.length === 5, "Fixture selection missing");
    render(<ChatMessage role="assistant" content={appended} isStreaming />);
    assert(node("pre") === pre && pre.isConnected, "Code block was remounted");
    assert(document.activeElement === pre, "Code block lost focus");
    assert(pre.scrollLeft === 120, "Code offset reset");
    assert(selection.anchorNode === text && selection.toString() === selected, "Code text selection changed");
    selection.removeAllRanges();
    return { sameNode: true, focused: true, scrollLeft: pre.scrollLeft, selectionPreserved: true };
  });

  check("link remains focused across append and completion", ({ render, node }) => {
    render(<ChatMessage role="assistant" content={content} isStreaming />);
    const link = node('a[href="https://example.com"]'); link.focus();
    for (const streaming of [true, false]) {
      render(<ChatMessage role="assistant" content={appended} isStreaming={streaming} />);
      assert(node('a[href="https://example.com"]') === link && document.activeElement === link, "Link remounted/lost focus");
    }
    return { sameNode: true, focused: true };
  });

  check("theme/locale updates refresh labels without remounting nodes", ({ render, node }) => {
    render(<ChatMessage role="assistant" content={content} theme="light" />);
    const table = node(".chat-ui-table-scroll"), pre = node("pre"), heading = node("h2"), task = node("input");
    table.focus(); table.scrollLeft = 80;
    render(<ChatMessage role="assistant" content={content} theme="dark" tableLabel="Tableau" codeLabel="Code" taskLabel="Tâche" footnoteLabel="Notes" footnoteBackLabel="Retour" />);
    assert(node(".chat-ui-table-scroll") === table && node("pre") === pre && node("h2") === heading && node("input") === task, "Theme/locale update remounted nodes");
    assert(table.getAttribute("aria-label") === "Tableau" && pre.getAttribute("aria-label") === "Code" && task.getAttribute("aria-label") === "Tâche", "Context labels did not update");
    assert(document.activeElement === table && table.scrollLeft === 80, "Theme/locale change lost reading state");
    const described = node("sup a").getAttribute("aria-describedby")!;
    assert(node("#" + CSS.escape(described)).textContent === "Notes", "Footnote description did not update");
    return { sameNodes: true, labelsUpdated: true, readingStatePreserved: true };
  });

  for (const collapsible of [false, true]) {
    check(`message typography inherits once (disclosure=${collapsible})`, ({ render, node }) => {
      const rootRem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const cases: [ChatUiStyle, number][] = [[{ fontSize: 24 }, 24], [{ "--chat-ui-font-size": "1.2em" }, 19.2], [{ "--chat-ui-font-size": "125%" }, 20], [{ "--chat-ui-font-size": "1.5rem" }, 1.5 * rootRem]];
      const sizes = [];
      for (const [style, expected] of cases) {
        render(<ChatMessage role="assistant" content="Readable body" style={style} collapsible={collapsible} />);
        const message = parseFloat(getComputedStyle(node("article")).fontSize), body = parseFloat(getComputedStyle(node(".chat-ui-markdown")).fontSize);
        assert(Math.abs(message - expected) < .02 && Math.abs(body - expected) < .02, `Expected ${expected}px once; message=${message}, body=${body}`);
        sizes.push({ expected, message, body });
      }
      return sizes;
    });
  }

  check("standalone Markdown and literal user messages retain size customization", ({ render, node }) => {
    for (const element of [<ChatMarkdown content="Standalone" style={{ "--chat-ui-font-size": "1.2em" }} />, <ChatMessage role="user" content="Literal user" style={{ "--chat-ui-font-size": "1.2em" }} />]) {
      render(element);
      const text = node(".chat-ui-user-text, .chat-ui-markdown");
      assert(Math.abs(parseFloat(getComputedStyle(text).fontSize) - 19.2) < .02, "Standalone/user size changed");
    }
    return { size: 19.2 };
  });
  return { passed, failed };
}
