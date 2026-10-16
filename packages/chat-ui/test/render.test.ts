import assert from "node:assert/strict";
import test from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ChatMarkdown, ChatMessage, type ChatMarkdownProps } from "../dist/index.js";
const render = (content: string, options: Partial<ChatMarkdownProps> = {}) => renderToStaticMarkup(h(ChatMarkdown, { content, ...options }));

test("renders semantic GFM headings, lists, tables, quotes, emphasis and code", () => {
  const html = render("# Heading\n\n**Bold** and *italic* and ~~old~~.\n\n- First\n- Second\n\n1. Ordered\n\n> Quote\n\n| Name | Value |\n| --- | --- |\n| Alpha | 42 |\n\n```ts\nconst x = '<script>';\n```\n\nInline `code`.\n\n---");
  for (const tag of ["h1", "strong", "em", "del", "ul", "ol", "li", "blockquote", "table", "thead", "tbody", "th", "td", "pre", "code", "hr"]) assert.match(html, new RegExp(`<${tag}(?: |/|>)`));
  assert.match(html, /&lt;script&gt;/); assert(!html.includes("**Bold**"));
  assert.match(html, /role="region" aria-label="Table/); assert.match(html, /<pre tabindex="0"/);
});

test("partial emphasis, code, links and tables render across accumulated streaming fragments", () => {
  for (const complete of ["A **bold phrase**.", "Use `inline code`.", "[Example](https://example.com)", "```js\nconsole.log('ok');\n```", "| Name | Value |\n| --- | --- |\n| Alpha | 42 |\n"]) {
    for (let i = 0; i <= complete.length; i++) {
      const html = render(complete.slice(0, i), { isStreaming: true });
      assert.match(html, /aria-busy="true"/); assert(!html.includes("streamdown:incomplete-link"));
      assert(!html.includes("<script"));
    }
    assert.match(render(complete), /aria-busy="false"/);
  }
  assert.match(render("A **bold phrase", { isStreaming: true }), /<strong>bold phrase<\/strong>/);
  assert.match(render("Use `inline code", { isStreaming: true }), /<code>inline code<\/code>/);
  assert(!render("[Example](https://exa", { isStreaming: true }).includes("<a "));
});

test("final text is parsed as authored, not repaired, truncated or rewritten", () => {
  assert.match(render("A **unfinished"), /\*\*unfinished/);
  assert.match(render("A **unfinished", { isStreaming: true }), /<strong>unfinished<\/strong>/);
  const content = Array.from({ length: 100 }, (_, i) => `Paragraph ${i}.`).join("\n\n");
  assert.match(render(content), /Paragraph 99/);
  assert.equal(content.split("\n\n").length, 100);
});

for (const content of ["<script>alert(1)</script>", "<iframe src='https://evil.example'></iframe>", "<img src=x onerror=alert(1)>", "<svg onload=alert(1)></svg>", "<style>body{display:none}</style>", "<a href='javascript:alert(1)'>click</a>"]) {
  test(`untrusted raw HTML is ignored: ${content.slice(0, 12)}`, () => {
    const html = render(content);
    assert(!/<(?:script|iframe|img|svg|style|a)\b/i.test(html)); assert(!/onerror=|onload=/i.test(html));
  });
}

for (const url of ["javascript:alert%281%29", "JAVASCRIPT:alert%281%29", "java&#x73;cript:alert%281%29", "java&#x09;script:alert%281%29", "data:text/html,evil", "vbscript:evil", "file:///etc/passwd", "//evil.example", "https://user:password@example.com", "streamdown:incomplete-link"]) {
  test(`unsafe link is inert: ${url}`, () => { assert(!render(`[click](${url})`).includes("<a ")); });
}

test("HTTP, HTTPS, mail, relative and fragment links remain usable without target opener", () => {
  for (const href of ["https://example.com/path?q=1", "http://localhost/docs", "mailto:hello@example.com", "/docs/path", "./relative", "#section"]) {
    const html = render(`[link](${href})`); assert(html.includes(`href="${href}"`)); assert.match(html, /rel="noopener noreferrer"/);
  }
});

test("remote images never render network-loading nodes or tracking URLs", () => {
  const html = render("![Safe alt](https://tracking.example/pixel.png)");
  assert.match(html, /Safe alt/); assert(!html.includes("tracking.example")); assert(!/<img\b/.test(html));
});

test("user messages remain literal, including Markdown, HTML and links", () => {
  const html = renderToStaticMarkup(h(ChatMessage, { role: "user", content: "**not bold** <script>alert(1)</script> [x](https://example.com)", isStreaming: true }));
  assert.match(html, /\*\*not bold\*\*/); assert.match(html, /&lt;script&gt;/); assert(!html.includes("<strong>")); assert(!html.includes("<a ")); assert(!html.includes("Generating response"));
});

test("assistant status announces boundaries separately, never token content in a live region", () => {
  const html = renderToStaticMarkup(h(ChatMessage, { role: "assistant", content: "**Synthetic**", isStreaming: true, streamingLabel: "Réponse en cours", authorLabel: "Mimi" }));
  assert.match(html, /aria-label="Mimi"/); assert.match(html, /role="status" aria-live="polite" aria-atomic="true">Réponse en cours<\/span>/);
  assert.match(html, /<strong>Synthetic<\/strong>/); assert(!html.includes('aria-live="assertive"'));
});

test("localizable disclosure and scrolling labels; explicit theme/style and language", () => {
  const html = renderToStaticMarkup(h(ChatMessage, { role: "assistant", content: "| A | B |\n| --- | --- |\n| 1 | 2 |", collapsible: true, initiallyExpanded: false,
    summaryLabel: "Afficher la réponse", theme: "dark", lang: "fr", style: { "--chat-ui-accent": "purple" }, tableLabel: "Tableau", contentLabel: "Contenu" }));
  assert.match(html, /<details><summary>Afficher la réponse<\/summary>/); assert.match(html, /data-theme="dark"/);
  assert.match(html, /--chat-ui-accent:purple/); assert.match(html, /lang="fr"/); assert.match(html, /aria-label="Tableau"/); assert.match(html, /aria-label="Contenu"/);
});

test("task lists are read-only and labelled, footnote labels are localizable", () => {
  const html = render("- [x] Done\n- [ ] Pending\n\nNote[^n].\n\n[^n]: Reference.", { taskLabel: "Tâche", footnoteLabel: "Notes", footnoteBackLabel: "Retour à la référence" });
  assert.match(html, /type="checkbox" disabled="" readOnly="" aria-label="Tâche"/i);
  assert.match(html, /checked=""/); assert.match(html, /Retour à la référence 1/); assert.match(html, />Notes<\/h2>/);
});

test("footnote IDs are scoped per message and reference/backlink targets exist", () => {
  const content = "Note[^1].\n\n[^1]: Safe reference.";
  const html = renderToStaticMarkup(h("div", null, h(ChatMarkdown, { content }), h(ChatMarkdown, { content })));
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map(m => m[1]); assert.equal(new Set(ids).size, ids.length);
  for (const match of html.matchAll(/href="#([^"]+)"/g)) assert(ids.includes(match[1]), `missing target ${match[1]}`);
  for (const match of html.matchAll(/aria-describedby="([^"]+)"/g)) assert(ids.includes(match[1]), `missing description ${match[1]}`);
});
