# Reviewed action cards — SDK45 validation

> Initial package-only delivery evidence. The subsequently requested Next.js demonstration integration is documented separately in [reviewed-demo-validation.md](reviewed-demo-validation.md); the original package tests and boundaries below are preserved.

## Delivery boundary

Optional `chat-ui` presentation over the **existing** `chat-actions` proposal/controller contracts. No new approval platform, domain mutation, HTTP endpoint, provider call, consumer enrollment or application deployment. Core/actions/server source remains unchanged and framework-neutral. The existing live Next.js chat stays read-only; these cards are not implicitly integrated into that application or MimiHome/MimiRelation/MimiJob.

### Safe projection

- `projectChatActionProposal` and its React-free `@jeremie/chat-ui/actions` entry project server-owned proposal identity/version/status into immutable safe DTOs.
- Default DTO/DOM excludes raw input, server scope, review/revision, output and exceptions. A reviewed pure application selector may expose only bounded plain strings and at most 20 labelled before/after changes. Empty values differ from absent values.
- Selector failures, invalid fields and over-limit previews produce fixed diagnostics and prevent reviewability. Result text is included only for explicit applied status, never inferred from payload presence or callback completion.
- Scope/proposal/action versions isolate identities. Existing known approval refusal codes become fixed non-success presentation; no raw errors are accepted. Expiry remains server evidence, not a browser-clock decision.
- The `chat-actions` workspace dependency supplies contract types only; the pure JS projection entry imports neither React nor actions runtime. Package entry, API report and strict tarball inventory are updated.

### Controlled card

- `ChatActionCard` defaults to read-only history. Explicit live opt-in, a safe reviewed preview and consumer callbacks are required for pending mutation controls.
- Request callbacks receive frozen coordinates only. The consumer authenticates the human, reloads canonical scope/proposal/version/revision and owns real backend authorization, CAS/idempotence and reconciliation.
- Synchronous in-flight guard blocks double/cross-action clicks and a new version's controls while an old request is outstanding. Resolving a callback does not prove applied/rejected: the controlled snapshot must reflect the actual server response.
- A failed or unresolved write outcome blocks the attempted version and requests status/reconciliation. Status callbacks are read-only by contract, never automatically called, never replay the mutation and cannot alone reopen an attempted pending version. A genuinely new reviewed server version can be supplied after reconciliation.
- Old request UI state cannot label a new scope/version as applied. Consumers must likewise discard late responses in their own state store; the README example explicitly uses an application-owned `acceptIfCurrent` guard.
- No fetching, polling, automatic retry/confirmation or browser timers. Callback deadlines are consumer-owned. Mount/rerender/history does not execute callbacks. Unmount suppresses late local state updates; deduplication is not claimed across mounts/tabs/restart.
- Literal previews/results, native details, labelled type=button controls, separate polite status, scoped themes and localizable labels. No raw HTML/Markdown action-body rendering or executable model markup.

## Verified commands and results

- All workspace package builds PASS: `/tmp/sdk45-packages-build.log`.
- Public API baseline PASS: `/tmp/sdk45-api-check.log`; UI API report regenerated using API Extractor local mode before validation.
- Release and offline consumer contract checks PASS: `/tmp/sdk45-release-check.log`, `/tmp/sdk45-contract-check.log`.
- Serial package/example checks PASS: `/tmp/sdk45-package-checks.log`, `/tmp/sdk45-example-checks.log`.
- Strict root TypeScript PASS, including a final reread after harness changes: `/tmp/sdk45-root-types-final.log`.
- Strict targeted TypeScript for proposal tests and browser fixtures PASS: `/tmp/sdk45-strict-tests.log`.
- All workspace package tests PASS: `/tmp/sdk45-package-tests.log`. UI **61/61** = previous 46 + 15 new proposal/card projection and SSR tests; `/tmp/sdk45-ui-tests.log`.
- Root **143/143**, no skips/failures: `/tmp/sdk45-root-tests.log`. Release/publisher regressions rerun after the tarball-harness correction: `/tmp/sdk45-release-regressions.log`.
- External installed-tarball consumers PASS with AI SDK **7.0.26 + React18.3.1/types18** and **7.0.31 + React19.2.7/types19**, Pi0.84.1 unchanged: `/tmp/sdk45-consumer-final.log`, exit0 in `/tmp/sdk45-consumer-final.exit`.
- The consumer fixture projects records from the existing real in-memory approval controller, including human refusal, stale version and cached applied outcomes. SSR history calls no callbacks; applied presentation does not cause another fake effect. This is synthetic Node execution, not a production durability or HTTP authorization certification.
- `git diff --check` PASS. Current source hashes are recorded in `/tmp/sdk45-evidence.json`.

## Browser verification

Actual Chromium DOM:

- Existing Markdown/activity regressions **10/10** unchanged.
- New action-card regressions **5/5**: double/cross-action clicks and version races; timeout/status without replay; rejection and scope isolation; unmount/pending promise/remounted history without replay; stable native details/focus/selection and locale updates.
- Final compact receipt: `/tmp/sdk45-browser-summary-final.json`. Test-only callbacks and programmatic DOM events are explicitly synthetic; no business backend is invoked.
- Actual keyboard Enter opened native details with visible solid focus ring: `/tmp/sdk45-keyboard.json`.
- Actual Space activated a synthetic confirmation callback; without explicit server outcome the card became uncertain, confirm/reject stayed disabled and status alone remained available: `/tmp/sdk45-keyboard-confirm.json`.
- Desktop/mobile screenshots saved and visually inspected: `/tmp/sdk45-cards-desktop.png`, `/tmp/sdk45-cards-mobile.png`.
- 390px viewport, 200% font (computed32px), explicit dark CSS tokens: no horizontal page overflow, all button labels wrap/fit, private marker absent: `/tmp/sdk45-mobile-reflow.json`. Viewport simulation is not physical mobile/browser certification.
- Axe4.14.0: zero automatic WCAG violations in the final inspected fixture. **30 color-contrast nodes remain incomplete/manual-review items** at the mobile inspection; this is not an all-checks-certified result. No actual screen-reader or human accessibility acceptance is claimed.
- Browser reported no page errors or console messages during inspection.

The technical fixture remains an engineering test surface, explicitly marked synthetic. It is not presented as a live business chat or a human approval service.

## Initial diagnostics and correction

- First browser evaluation used unsupported top-level await; switched to an async expression, without changing production code or weakening tests.
- First external consumer installation failed with registry404 for transitive `chat-actions`: adding the new type-contract edge required an exact local tarball override, just as the fixture already used for core/http. The harness now overrides that internal edge to its inspected local tarball, while checking the packed dependency's actual publishable version. No registry credential, dependency version, package publication or production resolution policy was changed.
- The initial orchestration receipt therefore ends nonzero at that consumer step; the corrected consumer suite was separately rerun and passed both matrices. Earlier successful build/API/check/test steps are preserved, not fabricated into a rerun of a single monolithic command.

## Remaining acceptance and non-goals

No live business action, consumer adoption, database durability/crash proof, actual screen-reader, cross-browser/device or full application-level approval recipe was run. The local guard is not durable exactly-once execution. No new Next.js application production build was needed for these package-only changes; the existing preview was not redeployed. No commit/push, package-registry publication, issue closure, credential change or installation/deployment authorization is implied by this implementation.
