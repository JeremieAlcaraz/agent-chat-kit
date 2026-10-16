# SDK #43 — shared streaming Markdown UI validation

Delivered locally for review. No commit/push, registry publication, consumer enrollment/adoption, deployment, credentials change or issue closure is implied by this report.

## Implementation and scope

- New optional `@jeremie/chat-ui` package: `ChatMarkdown` and `ChatMessage`, scoped CSS/themes, complete literal user text, GFM assistant text, streaming-only Remend repair, native disclosure and localizable accessible labels. No React dependency was added to portable/server packages. Existing applications were not migrated.
- HTML is ignored; only a bounded set of Markdown/GFM tags is rendered. No raw-HTML parser, arbitrary plugin/component override or HTML-injection API. Upstream URL safety is retained and further restricted; unsafe/incomplete links are inert. Images become alt text, not remote image/preload nodes. Code is plain escaped code, not an execution/highlighting engine.
- Labels/IDs: React IDs scope footnotes and backlinks, including the otherwise fixed mdast footnote heading ID/description. Code/table/body regions have meaningful roles, labels and visible focus. Boundary-only polite status avoids re-announcing growing paragraphs. Read-only labelled task checkboxes are presentation, not business actions.
- Focused scroll regions handle arrows/PageUp/PageDown with bounded offsets, including RTL; nested targets, selection modifiers and IME are not intercepted. No auto-focus, auto-scroll, transport, model selector, tools/activity or proposal/confirmation callbacks.
- API report, fixed release group, publisher, strict tarball inventory, CSS side-effect/export policy, Changeset, docs and external consumer fixture updated. CSS is explicitly imported by consumers; Node SSR never imports CSS as JS.
- The existing offline delivery contract asserted that its allowlist matched the fixed release group. Registration therefore also adds UI/React peer validation and a versioned release cohort: historical pre-0.4 receipts remain seven-package receipts; the pending 0.4 UI minor and later releases require eight packages (including prereleases). A consumer cannot update a package absent from the candidate. Existing grants/configurations are unchanged; UI opt-in changes the digest and needs a new matching grant. No collector, permission, enrollment, dispatcher or delivery is activated.

## Final validation

- `pnpm check`: PASS, including public API/release policy, consumer contract, package/example builds/checks and root TypeScript. `/tmp/sdk43-check-final.log`.
- `pnpm test`: PASS for all executed package/example/root tests. UI **26/26**, existing Pi **66/66**; root **137 pass / 139 total**, zero failures, two existing dev-command smokes skipped because port 3201 belongs to a developer session. That session was not stopped. `/tmp/sdk43-tests-final-rerun.log`.
- Offline consumer-contract suite **121/121**, including historical receipts, UI cohort completeness, missing candidate UI, fresh grant requirement and missing/incompatible React peers. `/tmp/sdk43-contract-tests.log`.
- Strict TypeScript checks of UI renderer tests and browser fixture: PASS.
- Frozen UI source/tests compiled and executed separately: **26/26**, existing installed dependencies reused read-only rather than independently reinstalled. `/tmp/sdk43-frozen-tests.log`; location `/tmp/sdk43-frozen-path.txt`.
- `pnpm build`: PASS, including standard Next.js/Turbopack production build. `/tmp/sdk43-build-turbopack-rerun.log`. The diagnostic `next build --webpack` also passed; it was not substituted for the standard build. `/tmp/sdk43-next-webpack.log`.
- `pnpm packages:consumer`: PASS, strict eight-tarball inventory and installed TypeScript/SSR/execution. Paired matrix: AI SDK7.0.26 + React18.3.1/types18.3.0 and AI SDK7.0.31 + React19.2.7/types19.2.17. Pi0.84.1 unchanged. CSS export resolves from the tarball and React is a peer, not a duplicate runtime dependency. `/tmp/sdk43-consumer-final.log`.
- `git diff --check`: PASS. Allowlisted hashes/exclusions: `/tmp/sdk43-evidence.json`.

## Browser evidence (synthetic local fixture)

The fixture is built by `pnpm --filter @jeremie/chat-ui preview:build` into the OS temp directory, served on loopback only. No model/provider/business API or personal data is used. The fixture/axe/esbuild are dev-only and excluded from the published tarball.

- Chromium responsive viewports **1280×960** and **390×844**, light/dark: no page-level horizontal overflow; tables scroll within their regions. Mobile-width and 200% font-size reflow checked. This is viewport testing, not physical mobile/Safari certification.
- Real key presses: Enter toggles native disclosure with visible focus; ArrowRight scrolls the table +40px, ArrowLeft in RTL -40px, PageDown scrolls the bounded body 224px. Streaming keeps focus and a manually collapsed disclosure closed, then clears busy/status at completion. Initial native horizontal scrolling did not advance in this harness; explicit target-only handlers were added and the actual key tests pass.
- Unsafe links inert, zero image/iframe nodes, unique IDs and existing description targets. No page errors or console messages at final inspection.
- Axe-core4.14.0: **zero automatic WCAG2A/AA/2.1A/AA violations** on inspected desktop/mobile themes. Manual-review items remain: clipped/out-of-view text prevented some contrast determinations; glyph-only footnote backlinks require manual label/name assessment. This is not a claim of complete accessibility certification or testing with a real screen reader. An initial `pre` label/role warning was corrected with an explicit region role.
- Final screenshots returned verified saved-image receipts and were visually inspected: `/tmp/sdk43-desktop-final.png`, `/tmp/sdk43-mobile-dark.png`.
- Assertions: `/tmp/sdk43-browser-desktop-check.json`, `/tmp/sdk43-mobile-final.json`, `/tmp/sdk43-streaming-focus.json`, `/tmp/sdk43-keyboard-disclosure.json`, `/tmp/sdk43-keyboard-table-scroll-final.json`, `/tmp/sdk43-keyboard-rtl.json`, `/tmp/sdk43-keyboard-body-scroll.json`.

## Failures retained, not represented as passes

The first workspace install exceeded its orchestration deadline. A filtered, prefer-offline install completed; the lockfile adds entries without deleting/updating previous resolutions. The first UI tests exposed a void-tag assertion issue, an encoded-control URI policy gap and duplicate fixed footnote heading IDs; these were corrected before final 26/26 runs.

The first root run caught the seven/eight-package contract mismatch and a supervision test timeout with approximately 30 minutes of reported elapsed time. Contract registration/history/React guards were corrected with regressions, not by removing the invariant. Supervision code and deadlines were not changed: its four tests passed in isolation and the full root rerun passed. Only the verified orphaned fixture process group from that failed test was cleaned; developer services were preserved. The exact host pause/scheduling cause is not proven.

A combined batch then reached its watchdog during Next/Turbopack compilation, after check/tests had passed. A diagnostic webpack build and the later standard full build both passed. Early screenshot calls exceeded the wrapper timeout although PNGs were subsequently found/read; final screenshots have normal saved-artifact verification. The browser session was reopened when it unexpectedly returned about:blank; assertions always required the intended fixture page.

## Watchdog corrections — after the initial review

Two browser-reproduced defects were repaired without changing the public API or dependencies:

- Inline Markdown renderer functions changed React component types on every render. Completed table/code/link nodes were remounted during append, losing focus, horizontal offsets and text selection. Renderer types now live at module scope; private per-message context supplies current labels/footnote IDs. Theme/locale updates change attributes without replacing these nodes. This preserves existing reading state when the completed block's content/AST position remains stable; arbitrary Markdown restructuring is not claimed to preserve every node.
- Both the message shell and nested Markdown applied the base font-size rule. A 24px message produced a 16px body, while relative variables compounded. Nested message Markdown now inherits the size already resolved at the message root. Standalone Markdown and literal user messages are unchanged.

The earlier focus proof concerned the external stream button/disclosure, not focus inside rendered Markdown. New persistent browser regressions in `packages/chat-ui/test/browser-regressions.tsx` cover table/code/link DOM identity, focus, offsets, code text selection, append/completion, theme/locale label updates and computed px/em/%/rem sizes with/without disclosure. Test-only `flushSync` waits for actual commits, avoiding an old-DOM/stream-start race. **Before the fix: six failed cases, one unaffected control passed. After: seven passed, zero failed.** These are real-browser checks, separate from `pnpm test`'s Node SSR suite. Baseline/final results: `/tmp/sdk43-repair-browser-before.json`, `/tmp/sdk43-repair-browser-after.json`.

The original timed preview stream was also rechecked at 390px: a completed table retained the same DOM node/content, focus and 80px offset across subsequent fragments while still streaming (`/tmp/sdk43-repair-real-stream.json`). The browser suite verifies a 120px code offset plus retained selected text and link focus through completion. Sizes now resolve once: 24px→24px, 1.2em→19.2px and 125%→20px in the 16px test host. Localized labels and footnote descriptions still update.

Final repair checks: UI **26/26**, root **137 pass / 139 total** with the same two dev-port skips; strict types for SSR/browser/regression fixtures; `pnpm check`, standard `pnpm build`, API compatibility, React18/19 external tarball matrix and `git diff --check` pass. Logs: `/tmp/sdk43-repair-ui.log`, `/tmp/sdk43-repair-check.log`, `/tmp/sdk43-repair-tests.log`, `/tmp/sdk43-repair-consumer.log`, `/tmp/sdk43-repair-build.log`. Updated source pins: `/tmp/sdk43-repair-evidence.json`; the original `/tmp/sdk43-evidence.json` is historical and must not be used as the corrected source pin. No commit/push, deployment, issue-state change or closure was performed by this repair.

## Remaining acceptance and sources

No business consumer has adopted this UI yet; tools/action cards and the MimiHome pilot remain subsequent tasks. Consumer delivery data validation is not actual connectivity, authorization or rollout proof. Manual screen-reader/cross-browser acceptance remains distinct from DOM/axe checks. Temporary evidence may disappear; this document preserves its meaning and limits.

Primary contracts consulted: installed `react-markdown`10.1.0 README/security/types and official source, `remark-gfm`4.0.1, Remend1.4.0 README/types, `mdast-util-to-hast` footnote source, installed Next CLI help and existing repository API/release/consumer-contract conventions. The existing root Streamdown integration was not replaced. No framework, existing dependency version, safety guard or test timeout was upgraded/relaxed to pass validation.
