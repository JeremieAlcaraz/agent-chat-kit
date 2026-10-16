# SDK #44 — ordered agent and tool activity

Local implementation delivered for review, not committed/pushed/released/deployed or accepted/closed by this report. Existing consumers, server/client adapters, portable wire events, credentials and Work Graph configuration are unchanged.

## Scope and decisions

- `chat-ui/src/activity.ts`: pure immutable projections from an accumulated portable prefix or existing AI SDK7 UIMessage parts. Existing `activity`/tool/terminal semantics are reused; no new wire protocol, tool invocation, HTTP request, approval, retry or business mutation.
- Entries are keyed by run + kind + call/activity ID, in first observed identity order. Updates keep the same row; direct tool completion/failure/denial is sticky. Identity conflicts, orphan updates, contradictory outcomes and bounds produce fixed technical warnings without payloads. A missing-start explicit end can still be terminal evidence with an orphan warning; no start time is fabricated.
- Persistent activity IDs represent latest explicit state (not invented retry episodes). First portable run termination closes the prefix. Already completed tools stay completed on cancellation; unresolved calls become interrupted/unknown, never fake success or proof of a rolled-back business operation. Explicit `finish.reason=error` is a failed run.
- AI SDK7 `preliminary=true` is provisional, not completion. Static/dynamic tools and persistent data activity parts are supported. Approval states are read-only pending/denied labels, not action cards. Text/reasoning/files/unknown extensions are ignored by the projection, not removed from the source message. Run/abort facts absent from persisted parts remain unknown unless supplied by the consumer; ready/idle alone is not success.
- Raw args, updates, output, activity/error messages are absent from the default DTO and DOM. A synchronous pure reviewed selector can select bounded plain-string labels/summaries/details. Exceptions/invalid text have fixed diagnostics, not raw errors/logs. This is a trust boundary, not automatic PII detection; private data must be filtered server-side before transport. Hiding a DOM field does not remove a secret already sent to a browser.
- Durations are omitted unless a trusted selector supplies finite ordered execution timestamps for a completed/failed item. No arrival-clock timing, ticking timer, or invented execution duration for pending/denied/interrupted calls. Current portable events contain no timestamps.
- `activity-view.tsx`: read-only ordered feed, separate technical/business labels, status text plus mark, native details, localizable labels, theme/size variables and stable keyed rows. Run boundary has a separate polite status, not a live region around every payload update. No confirmation/retry callbacks.
- Root UI exports, pure server-safe `./activity` subpath, API report, Changeset, strict tarball inventory, fixture, docs and type-only core dependency added. Pure subpath imports no React/AI SDK runtime. No React dependency was added to core/server packages and no AI SDK peer was imposed on UI consumers.

## Compatibility investigation

Installed AI SDK7.0.26 source/types (`ui-messages.ts`, `process-ui-message-stream.ts`) confirm provisional output is retained on reconstructed parts. Existing SDK encoder emits `preliminary=true/false`; existing `ObservableChat` retains complete nontext parts. No source patch to these adapters/client was necessary. A callback/stream suffix must not be interpreted as an execution/reconnect command; projections only read.

The installed-tarball fixture exercises fake native Pi events through `mapPiSessionEvent`, portable encoding and the real AI SDK/client reconstruction. It observes provisional output still running, final completion and reviewed summaries in React SSR. It verifies nontext parts remain, source parts are unchanged, private input/result canaries never reach the serialized message/DOM, repeated history projection is deterministic and the fetch count remains one. This does not test live Pi/provider reconnect persistence or any deployed application's integration.

Primary sources: installed package contracts/source and official [UIMessage](https://ai-sdk.dev/docs/reference/ai-sdk-core/ui-message), [custom data parts](https://ai-sdk.dev/docs/ai-sdk-ui/streaming-data), [tool UI usage](https://ai-sdk.dev/docs/ai-sdk-ui/chatbot-tool-usage) and [stream protocol](https://ai-sdk.dev/docs/ai-sdk-ui/stream-protocol) documentation. No SDK/dependency version upgrade was needed.

## Final checks

- UI Node suite **46/46**: 26 existing Markdown tests plus 20 activity/security/state/render tests. Interleaving, duplicate/late events, empty updates, name conflicts, orphan evidence, error/cancel/unknown, run isolation, selector failures, trusted timing, provisional/static/dynamic AI parts, approvals, literal output and privacy defaults covered. `/tmp/sdk44-tests-ui-final.log` and `/tmp/sdk44-tests.log`.
- Strict TypeScript of all UI/activity/browser/regression tests: PASS.
- Frozen source/tests compiled separately: **46/46**, installed dependencies reused read-only rather than independently reinstalled. `/tmp/sdk44-frozen-tests.log`, location `/tmp/sdk44-frozen-path.txt`.
- `pnpm check`: PASS including API/release policy, package/example checks/builds and consumer contract. `/tmp/sdk44-check.log`.
- `pnpm test`: all executed suites PASS, including Pi66/66 and root137/139. Two existing dev teardown smokes skipped because port3201 belongs to an existing developer session, left intact. `/tmp/sdk44-tests.log`.
- Standard `pnpm build` including Next/Turbopack: PASS. `/tmp/sdk44-build.log`.
- `pnpm packages:consumer`: eight strict tarballs, UI's new projection/view files and pure subpath, exact packed core dependency; installed compile/runtime matrix PASS at AI7.0.26 + React18.3.1/types18 and AI7.0.31 + React19.2.7/types19; Pi0.84.1 unchanged. `/tmp/sdk44-consumer-final.log`.
- `git diff --check`: PASS. Source hashes/exclusions: `/tmp/sdk44-evidence.json`.

## Browser checks (synthetic loopback fixture)

- **10/10 browser regressions**: seven existing reading-state/typography regressions plus activity details/focus/selection through updates/completion/locale changes, disclosure isolation across runs reusing the same call ID, and literal/private-data-safe details with no action/script/form/image DOM. `/tmp/sdk44-browser-summary.json`.
- Real Enter key toggles native details with visible focus. `/tmp/sdk44-keyboard.json`.
- Desktop1280×960/light and responsive390×844/dark: source order retained, provisional/in-progress vs completed distinguished; cancel leaves completed outcomes intact and unresolved lookup interrupted. No page overflow, including 200% font reflow; raw canary absent from DOM. `/tmp/sdk44-desktop-check.json`, `/tmp/sdk44-mobile-check.json`.
- Axe4.14: zero automatic WCAG2A/AA/2.1A/AA violations on inspected fixture states. Existing incomplete contrast checks for clipped/out-of-view text and footnote glyph-name checks still require manual assessment. No real screen reader/physical mobile/Safari/Firefox certification is claimed.
- Saved-artifact receipts and visual inspection: `/tmp/sdk44-desktop.png`, `/tmp/sdk44-mobile.png`. Browser fixture/axe are dev-only and absent from published tarballs; the helper's OS-temp directory/global test name retains its historical sdk43 name.

## Limits and retained diagnostics

The first strict test-type pass rejected a deliberately throwing getter inferred as `void`; its explicit string return type was corrected, without casting around the production API. A new trailing blank CSS line was removed before the final packaging run. No safety rule, assertion or test timeout was relaxed. Earlier exploratory logs are not substituted for final checks.

The callback contract is synchronous/pure trusted application code; the library is not a sandbox and cannot guarantee secrecy when a caller explicitly returns sensitive text. Timeline order is observed identity order, not a fabricated timestamp-accurate total execution chronology. Historical snapshots require actual lifecycle context to distinguish active vs unavailable outcomes. Replay/duplicate projection tests do not prove live transport reconnect or application persistence support. Activity state is not business mutation authorization or evidence of a rollback. Consumer adoption, action/confirmation cards, actual device/assistive-technology acceptance and deployment remain separate work.
