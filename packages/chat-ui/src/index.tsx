"use client";

import { createContext, useContext, useId, type CSSProperties, type ReactElement, type KeyboardEvent } from "react";
import Markdown, { defaultUrlTransform, type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remend from "remend";

export * from "./actions.js";
export { ChatActionCard, type ChatActionCardProps, type ChatActionCardRequest, type ChatActionCardCallback } from "./action-card.js";
export * from "./activity.js";
export { ChatActivityFeed, type ChatActivityFeedProps } from "./activity-view.js";

/** Inherit consumer variables, or explicitly select the built-in color palette. */
export type ChatUiTheme = "inherit" | "light" | "dark";

/** Scoped CSS variables; no stylesheet/framework or global theme is imposed. */
export type ChatUiStyle = CSSProperties & Partial<Record<
  "--chat-ui-fg" | "--chat-ui-bg" | "--chat-ui-muted" | "--chat-ui-border" |
  "--chat-ui-accent" | "--chat-ui-code-bg" | "--chat-ui-font-size" | "--chat-ui-max-block-size",
  string
>>;

/** Presentation only: pass accumulated text, never token deltas or tool payloads. */
export type ChatMarkdownProps = {
  content: string;
  /** Repair incomplete formatting only while streaming; never mutate stored/final text. */
  isStreaming?: boolean;
  theme?: ChatUiTheme;
  className?: string;
  style?: ChatUiStyle;
  lang?: string;
  /** Localizable labels for keyboard-scrollable regions. */
  tableLabel?: string;
  codeLabel?: string;
  contentLabel?: string;
  taskLabel?: string;
  footnoteLabel?: string;
  footnoteBackLabel?: string;
};

const elements = ["p", "h1", "h2", "h3", "h4", "h5", "h6", "strong", "em", "del", "blockquote", "ul", "ol", "li", "a", "img", "code", "pre", "hr", "br", "table", "thead", "tbody", "tr", "th", "td", "input", "section", "sup"];

// Keep relative/fragment links and HTTP(S)/mail links; never activate partial URLs,
// data URLs, protocol-relative links, credentials, controls or arbitrary schemes.
function safeHref(value: string): string | undefined {
  if (!value || defaultUrlTransform(value) !== value || /[\u0000-\u0020\u007f\\]/u.test(value) || value.startsWith("//")) return undefined;
  try {
    const url = new URL(value, "https://chat-ui.invalid/");
    if (!["https:", "http:", "mailto:"].includes(url.protocol) || url.username || url.password) return undefined;
    return value;
  } catch { return undefined; }
}

// Target-only scrolling keeps nested links/controls and selection/modifier shortcuts native.
function scrollRegion(event: KeyboardEvent<HTMLElement>): void {
  if (event.target !== event.currentTarget || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.nativeEvent.isComposing) return;
  const element = event.currentTarget;
  let left = element.scrollLeft, top = element.scrollTop;
  if (event.key === "ArrowRight") left += 40;
  if (event.key === "ArrowLeft") left -= 40;
  if (event.key === "ArrowDown") top += 40;
  if (event.key === "ArrowUp") top -= 40;
  if (event.key === "PageDown") top += element.clientHeight;
  if (event.key === "PageUp") top -= element.clientHeight;
  const horizontalLimit = Math.max(0, element.scrollWidth - element.clientWidth);
  const rtl = getComputedStyle(element).direction === "rtl";
  left = Math.max(rtl ? -horizontalLimit : 0, Math.min(left, rtl ? 0 : horizontalLimit));
  top = Math.max(0, Math.min(top, element.scrollHeight - element.clientHeight));
  if (left !== element.scrollLeft || top !== element.scrollTop) {
    event.preventDefault();
    element.scrollLeft = left; element.scrollTop = top;
  }
}

const RendererContext = createContext<{
  tableLabel: string; codeLabel: string; taskLabel: string; footnoteLabelId: string;
} | null>(null);

function useRendererOptions() {
  const options = useContext(RendererContext);
  if (!options) throw new Error("Markdown renderer context is missing.");
  return options;
}

// Component types must stay stable across appends, completion and locale/theme updates.
// Context updates attributes without replacing focused/scrolled/selected DOM nodes.
const markdownComponents: Components = {
  a: function SafeAnchor({ href, children, title, id, "aria-label": label, "aria-describedby": description }) {
    const { footnoteLabelId } = useRendererOptions();
    return href
      ? <a href={href} title={title} id={id} aria-label={label} aria-describedby={description === "footnote-label" ? footnoteLabelId : description} rel="noopener noreferrer">{children}</a>
      : <span id={id}>{children}</span>;
  },
  h2: function ScopedHeading({ id, className, children }) {
    const { footnoteLabelId } = useRendererOptions();
    // mdast-util-to-hast uses a fixed heading ID even with clobberPrefix.
    return <h2 id={id === "footnote-label" ? footnoteLabelId : id} className={className}>{children}</h2>;
  },
  input: function ReadOnlyTask({ checked }) {
    const { taskLabel } = useRendererOptions();
    return <input type="checkbox" checked={Boolean(checked)} disabled readOnly aria-label={taskLabel} />;
  },
  // Images may track users or expose sensitive URLs. Preserve alt text only.
  img: function ImageAlt({ alt }) { return <span className="chat-ui-image-alt">{alt}</span>; },
  table: function ScrollableTable({ children }) {
    const { tableLabel } = useRendererOptions();
    return <div className="chat-ui-table-scroll" role="region" aria-label={tableLabel} tabIndex={0} onKeyDown={scrollRegion}><table>{children}</table></div>;
  },
  pre: function ScrollableCode({ children }) {
    const { codeLabel } = useRendererOptions();
    return <pre tabIndex={0} role="region" aria-label={codeLabel} onKeyDown={scrollRegion}>{children}</pre>;
  },
};

/** Safe GFM Markdown. No raw HTML, remote images, arbitrary plugins or HTML injection. */
export function ChatMarkdown({ content, isStreaming = false, theme = "inherit", className, style, lang,
  tableLabel = "Table (scroll horizontally if needed)", codeLabel = "Code block (scroll horizontally if needed)", contentLabel = "Message content", taskLabel = "Task",
  footnoteLabel = "Footnotes", footnoteBackLabel = "Back to reference",
}: ChatMarkdownProps): ReactElement {
  const id = useId();
  const footnoteLabelId = `chat-${id}-footnote-label`;
  const text = isStreaming ? remend(content, { katex: false, inlineKatex: false }) : content;
  return <div className={["chat-ui", "chat-ui-markdown", className].filter(Boolean).join(" ")}
    data-theme={theme === "inherit" ? undefined : theme} style={style} lang={lang} aria-busy={isStreaming}
    role="region" aria-label={contentLabel} tabIndex={0} onKeyDown={scrollRegion}>
    <RendererContext.Provider value={{ tableLabel, codeLabel, taskLabel, footnoteLabelId }}>
    <Markdown remarkPlugins={[remarkGfm]} skipHtml allowedElements={elements}
      remarkRehypeOptions={{ clobberPrefix: `chat-${id}-`, footnoteLabel,
        footnoteBackLabel: (index, rereference) => `${footnoteBackLabel} ${index + 1}${rereference > 1 ? `-${rereference}` : ""}` }}
      urlTransform={safeHref} components={markdownComponents}>{text}</Markdown>
    </RendererContext.Provider>
  </div>;
}

/** User text is always literal; assistant text uses the safe Markdown renderer. */
export type ChatMessageProps = ChatMarkdownProps & {
  role: "user" | "assistant";
  authorLabel?: string;
  /** Native details/summary disclosure; no truncation or server-side text rewriting. */
  collapsible?: boolean;
  initiallyExpanded?: boolean;
  summaryLabel?: string;
  streamingLabel?: string;
};

/** Message presentation, without transport, model selection, tools or business actions. */
export function ChatMessage({ role, authorLabel, collapsible = false, initiallyExpanded = true,
  summaryLabel = "Response", streamingLabel = "Generating response", ...markdown }: ChatMessageProps): ReactElement {
  const author = authorLabel?.trim() || (role === "user" ? "You" : "Assistant");
  const streaming = role === "assistant" && Boolean(markdown.isStreaming);
  const body = role === "user"
    ? <div className="chat-ui-user-text">{markdown.content}</div>
    : <ChatMarkdown {...markdown} theme="inherit" className={undefined} style={undefined} />;
  return <article className={["chat-ui", "chat-ui-message", markdown.className].filter(Boolean).join(" ")}
    data-role={role} data-theme={markdown.theme === "inherit" ? undefined : markdown.theme}
    style={markdown.style} lang={markdown.lang} aria-label={author}>
    <header className="chat-ui-author">{author}</header>
    {collapsible ? <details open={initiallyExpanded}><summary>{summaryLabel.trim() || "Response"}</summary>{body}</details> : body}
    {/* Announce run boundaries, not the whole message again for every streamed token. */}
    <span className="chat-ui-status" role="status" aria-live="polite" aria-atomic="true">{streaming ? streamingLabel : ""}</span>
  </article>;
}
