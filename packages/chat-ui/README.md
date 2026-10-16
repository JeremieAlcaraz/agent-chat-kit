# @jeremie/chat-ui

Opt-in React presentation for safe streaming Markdown, literal user messages, read-only activity and reviewed action cards. No transport, model chooser, tool execution, server authorization, business mutation, automatic retry, auto-scroll or application integration. Human action-card callbacks are explicitly consumer-owned. The portable core stays framework-neutral.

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

## Ordered agent/tool activity

```tsx
import { ChatActivityFeed } from '@jeremie/chat-ui';
import { projectChatActivityEvents, projectAiSdkChatActivity } from '@jeremie/chat-ui/activity';

const snapshot = projectChatActivityEvents(accumulatedPortableEvents, {
  runId: serverOwnedRunId,
  runStatus: 'running', // actual lifecycle evidence, not a guess from a render
  selectPresentation: item => ({
    label: item.technicalName === 'lookup' ? 'Search records' : item.technicalName,
    // Optional summary/details: explicitly select reviewed fields, never stringify raw payloads.
  }),
});
<ChatActivityFeed snapshot={snapshot} theme="dark" />
// For reconciled AI SDK 7 parts instead:
const fromMessage = projectAiSdkChatActivity(message, { runStatus: knownRunStatus });
```

These are pure projections of an accumulated event prefix or an existing message snapshot, not an execution controller or new wire protocol. They never call tools, retry, approve, request the network or mutate message parts. The `./activity` entry imports neither React nor AI SDK at runtime and can be used server-side; the root entry is a React client boundary. The small core dependency supplies existing portable types, with no React added to core/server packages. No AI SDK peer/runtime is required just to use this UI.

- Order is **first observed identity**, not guessed chronological execution time. `runId` isolates reused tool call IDs; tool/activity namespaces are distinct. Preserve the identity across renders/history; use a new one for a new execution. AI snapshots default to `message.id`.
- Tool completion/error/denial is sticky per identity. Retransmitted starts/updates cannot reopen it; contradictory names/outcomes produce bounded warning codes. Orphan updates do not fabricate starts; an explicit end without start remains terminal evidence with a warning. Persistent activity nodes such as Pi retry status may explicitly change again while a run is live, without invented retry episodes.
- A successful stream finish is not proof that every tool completed: unresolved calls become unknown. Cancellation/failure marks them interrupted, **not failed/undone**. Explicit completed outcomes remain completed. The first terminal portable run event closes that prefix; later events cannot reopen it.
- Historical/AI lifecycle is `unknown` by default. Supply actual running/finish/abort/error evidence from the consumer when available. AI message parts alone do not persist every run/abort fact. A ready/idle transport is not proof of success. `preliminary: true` output stays in progress; absence of the flag on a valid final result means final per AI SDK7. Approval states remain pending/denied, with no buttons or callbacks. In-progress tool parts describe an observed call lifecycle, not proof of an exact physical execution start.
- Raw args/updates/results/activity/error messages are omitted by default. Synchronous, pure `selectPresentation` is an **application trust boundary**; it receives temporary raw selected contexts and must return only reviewed plain-string label/summary/details fields. Callback exceptions and invalid fields become bounded diagnostics without raw errors/logging. Strings are escaped, never Markdown/HTML; labels/summary/details are bounded to 200/1000/4000 characters. This is not a universal secret scanner. Filtering must happen **on the server before transport**; a hidden DOM field does not make a secret already sent to the browser private.
- `selectTiming` optionally supplies trusted execution timestamps. Only finite ordered start/end evidence on completed/failed items yields a static duration. No browser arrival clock, ticking timer or duration for unresolved/denied calls. The portable events currently carry no timestamps.
- At most 200 entries by default (`maxItems` 1–1000). Exceeding the bound or invalid/conflicting evidence produces fixed warning codes and a generic visible reconstruction notice, not silent completeness. IDs/names are bounded; payloads are not copied into public DTOs. Snapshot/items are immutable. Selectors must not mutate inputs or perform side effects; they may be invoked again during history/render projection.

`ChatActivityFeed` has stable keyed rows/native details, literal summaries and separate technical/business names. No status is communicated by color alone. Localize `label`, `runLabel`, `detailsLabel`, `durationLabel`, `emptyLabel`, `warningLabel`, `statusLabels` and `runStatusLabels`. Only the run boundary is a polite status region, not every changing payload. Existing client/encoders already retain nontext parts; integrations must not text-filter them.

## Reviewed action cards

```tsx
import { ChatActionCard } from '@jeremie/chat-ui';
import { projectChatActionProposal } from '@jeremie/chat-ui/actions';

// proposal is an authenticated server record, not model-generated JSON.
const snapshot = projectChatActionProposal(proposal, {
  scopeId: ownedActorResourceConversationKey,
  selectPresentation: p => ({
    title: 'Update a note', summary: 'A reviewed, server-filtered change.',
    // Explicitly select approved plain strings from p.review / p.output.
    // Never JSON.stringify arbitrary input, scope, review or output.
  }),
});
<ChatActionCard snapshot={snapshot} interactive
  onConfirm={async request => {
    acceptIfCurrent(request, await applicationApi.confirm(request.id, request.version));
  }}
  onReject={async request => {
    acceptIfCurrent(request, await applicationApi.reject(request.id, request.version));
  }}
  onCheckStatus={async request => {
    acceptIfCurrent(request, await applicationApi.readStatus(request.id)); // READ ONLY
  }}
/>
```

The API functions and `acceptIfCurrent` above are application-owned, not new SDK endpoints. That state helper must accept only an authenticated response for the expected scope/ID, and update controlled proposal state only while the request still matches the currently selected scope/ID/version; discard late responses after a resource/version change. Import the CSS once as above. Reuse the existing `chat-actions` approval controller, store and authenticated human route. The UI does not implement another approval protocol, provide credentials, grant permissions, change inputs, edit proposals or execute business actions. The small `chat-actions` dependency supplies types only; the `./actions` projection entry has no React/AI SDK/browser imports. Core/actions/server packages gain no React dependency.

`projectChatActionProposal` maps actual `proposed/applying/applied/rejected/expired/stale/uncertain` records to immutable safe snapshots (`proposed` displays as `pending`). Optional `errorCode` accepts only existing `ChatApprovalErrorCode` values: expired/stale/uncertain stay explicit, other refusals display a generic non-success `error`. Do not pass raw exceptions/messages. Results are included only for explicit applied status. No expiry, success, cancellation rollback or retry safety is inferred from a browser clock, elapsed request or supplied result text.

A reviewed selector may return `title` (200 characters), `summary` (1000), `details` (4000), `result` (2000) and at most 20 changes with `label` (200), optional `before/after` (1000 each). Empty before/after strings mean empty values, not missing fields. Everything is literal escaped text, not Markdown/HTML. Default projections omit all raw arguments, server scope/revision, previews, results and private errors. Invalid/failed/truncated presentation yields fixed diagnostics and disables reviewability, rather than authorizing a partial change preview. Selectors are trusted synchronous pure application code, not a sandbox or universal secret scanner. Server filtering before transport remains required.

The identity key includes consumer-owned `scopeId`, proposal ID/version and action ID/version. `scopeId` is a correlation boundary, never a human capability or authority. Requests contain these coordinates only, frozen; the server must reload canonical actor/resource/conversation/proposal, authenticate the human, verify version/revision, authorize and apply with appropriate CAS/idempotence. Do not spread request fields into trusted server context.

Cards default to **read-only history**. Explicit `interactive` plus reviewed preview and callbacks enables pending controls. Rendering, mounting, rerendering, restored history and callback replacement never execute a callback. Native type=button controls and details are keyboard accessible and localizable; no forms submit implicitly. Labels/themes use the same scoped styling as messages.

A synchronous local lock blocks confirm/reject/status double-click races while a callback is outstanding, including a prop identity/version change. This is a mounted-instance UX guard, not global/durable deduplication: different mounts, tabs, remounts or restart still require real server CAS/idempotence. The consumer must give network calls bounded deadlines. The component never retries, polls or installs timers.

**Resolving a callback is not an applied/rejected outcome.** Callbacks must update controlled `snapshot` from the actual server response. If a write callback throws or finishes while the original proposal is still pending, controls remain disabled and the UI requests status/reconciliation; exceptions are not rendered or logged. A successful status callback alone does not reopen that attempted version. Supply a new genuinely reviewed server version after reconciliation if further action is needed. Explicit subsequent server terminal/applying states are displayed directly. A failed status check never resends the original operation. Old request UI state is scoped to its original key and cannot label a new scope/version as applied; consumers must likewise reject stale async responses in their own data store.

Localizable props cover all statuses, before/after/missing/result/details labels, confirm/reject/status buttons, progress/read-only/preview/diagnostic/uncertainty notices. Only the small status region is polite-live; entire reviews/results are not repeatedly announced. Programmatic browser checks are not actual screen-reader certification.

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

`pnpm build`, `pnpm test`, `pnpm check`; `pnpm preview:build` builds a synthetic local browser fixture in the OS temporary directory (`sdk43-browser`) (no service started). In the browser fixture, `window.sdk43Regressions()` runs ten browser-only regressions (expect `failed: []`): stable table/code/link DOM, focus/scroll/selection during append/completion, locale/theme label refresh, computed sizes with/without disclosure, and activity disclosure/focus/selection, run isolation and safe details. These browser regressions use test-only React DOM `flushSync` to await actual commits; they are separate from the Node SSR suite and are not silently run by `pnpm test`.

`window.sdk45Regressions()` additionally runs five asynchronous action-card DOM regressions: double/cross-action clicks and version races, timeout/status without replay, explicit rejection and scope isolation, unmount/history without replay, and stable native details/focus/selection. The Node SSR/projection suite totals 61 tests (46 existing plus 15 proposal/card tests). These synthetic callbacks do not certify real authorization, database effects, durable idempotence or assistive technology.

The workspace API/release/tarball checks include this package and its CSS. New package membership does not enroll a consumer or enable delivery; enrollment/propagation of UI is deferred to the delivery tasks.

Source contracts: [react-markdown 10.1.0](https://github.com/remarkjs/react-markdown/tree/10.1.0), [remark-gfm](https://github.com/remarkjs/remark-gfm), and [Remend](https://github.com/vercel/streamdown/tree/main/packages/remend). Security, streaming, browser and compatibility evidence is recorded separately in the workspace validation report.
