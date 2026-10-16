# @jeremie/chat-ui

Opt-in React presentation for safe streaming Markdown and literal user messages. No transport, model chooser, tools/actions, business mutation, auto-scroll or application integration. The portable core stays framework-neutral.

## Use

```tsx
import { ChatMessage } from '@jeremie/chat-ui';
import '@jeremie/chat-ui/styles.css'; // once, in the application's CSS entry/root layout

<ChatMessage
  role="assistant"
  content={accumulatedText}
  isStreaming={runIsStreaming}
  authorLabel="Mimi"
  streamingLabel="Réponse en cours"
  theme="dark"
/>
```

`content` is the entire accumulated text, not a delta. Keep the original content/history unchanged. Only streaming presentation uses Remend to close incomplete formatting; completed text uses standard CommonMark + GFM, without heuristic repair or truncation. Batch very frequent token updates in the consumer; this package does not own stream scheduling. `role="user"` renders literal text, never Markdown/HTML. Do not pass raw tool payloads or unfiltered private provider data.

Markdown renderer component types remain stable across appends/completion and theme/locale changes, preserving focus, scroll offsets and selections in completed blocks whose AST position/content stays stable. Label updates use private per-message context; renderer state is not shared between messages.

`ChatMarkdown` exposes the renderer without the message shell. Both components support scoped `className`, `style`, `lang`, `theme` (`inherit`, `light`, `dark`) and localizable `tableLabel`, `codeLabel`, `contentLabel`, `taskLabel`, `footnoteLabel` and `footnoteBackLabel`. `ChatMessage` adds `authorLabel`, `streamingLabel` and optional native `collapsible` disclosure with `summaryLabel` and `initiallyExpanded`. The disclosure initially opens by default and preserves native keyboard behavior. To change disclosure state intentionally, remount it; no imperative toggle/replay callback is exposed.

## Styling and accessibility

No Tailwind, global reset, remote fonts, icons or automatic dark-mode switch. Import the exported stylesheet explicitly. It is marked as a CSS side effect so bundlers preserve it; JS does not import CSS, allowing ordinary Node SSR. Override these scoped variables on the message or an ancestor:

- `--chat-ui-fg`, `--chat-ui-bg`, `--chat-ui-muted`, `--chat-ui-border`
- `--chat-ui-accent`, `--chat-ui-code-bg`, `--chat-ui-font-size`
- `--chat-ui-max-block-size` (default `none`; content remains complete and keyboard-scrollable)

Typography is resolved once at the message root: inner assistant Markdown inherits it through either disclosure layout. `style.fontSize` and relative `--chat-ui-font-size` values (`em`, `%`) therefore do not get reset or compounded. Standalone Markdown and literal user messages retain their own size customization.

Use `theme="inherit"` for consumer-defined variables. Explicit palette values can still be overridden by inline style or more specific consumer CSS. There are no animations. Tables/code scroll independently; long prose wraps. Headings/lists/tables use native semantics. Regions and disclosure controls have visible keyboard focus. Focused scroll regions handle arrow/PageUp/PageDown keys within their bounds (including RTL horizontal offsets), without intercepting modifiers or nested controls. Task-list checkboxes are labelled and read-only/disabled, not business actions. Message content is not an `aria-live` region: only a separate polite status announces generation boundaries, not each growing paragraph. Provide local labels and the correct document language. Browser accessibility-tree checks do not replace a real assistive-technology/user review.

Footnote IDs, references and descriptions are scoped per rendered component with React `useId`. With multiple independent SSR/client roots, use React's matching `identifierPrefix` convention. This does not require or change message IDs in a wire protocol.

## Security boundary

React Markdown 10 + GFM; no raw HTML parser, arbitrary plugins, custom HTML/component injection or `dangerouslySetInnerHTML` API. HTML is ignored, including unsupported blocks. Links pass the upstream safe URL transform plus a stricter HTTP/HTTPS/mail/relative policy: other schemes, controls, backslashes, userinfo and protocol-relative links are inert. Partial streaming links are inert until complete. Links stay in the same tab; rel is `noopener noreferrer`. Images render alt text only, never remote image/preload nodes, to avoid tracking or hidden URL requests. Math/Mermaid/highlighting engines and copy/execute buttons are not included; code remains readable plain code. A consumer's own CSS/labels/components remain trusted application code, not a sandbox.

## Compatibility and validation

ESM; React **>=18.3.1 <20**, with one consumer-owned React runtime. React DOM is only a test/SSR dependency here, not a runtime dependency. Type declarations support React types >=18.3.0 <20. React 18.3.1/types18 and React19.2.7/types19 are checked from installed tarballs. Browser acceptance uses React19. This is React UI, not a native Svelte/React Native component; existing consumers are unchanged.

`pnpm build`, `pnpm test`, `pnpm check`; `pnpm preview:build` builds a synthetic local browser fixture in the OS temporary directory (`sdk43-browser`) (no service started). In the browser fixture, `window.sdk43Regressions()` runs seven browser-only regressions (expect `failed: []`): stable table/code/link DOM, focus/scroll/selection during append/completion, locale/theme label refresh and computed sizes with/without disclosure. These browser regressions use test-only React DOM `flushSync` to await actual commits; they are separate from the Node SSR suite and are not silently run by `pnpm test`.

The workspace API/release/tarball checks include this package and its CSS. New package membership does not enroll a consumer or enable delivery; enrollment/propagation of UI is deferred to the delivery tasks.

Source contracts: [react-markdown 10.1.0](https://github.com/remarkjs/react-markdown/tree/10.1.0), [remark-gfm](https://github.com/remarkjs/remark-gfm), and [Remend](https://github.com/vercel/streamdown/tree/main/packages/remend). Security, streaming, browser and compatibility evidence is recorded separately in the workspace validation report.
