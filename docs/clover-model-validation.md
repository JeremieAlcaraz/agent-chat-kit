# SDK #42 — Clover model catalog and explicit selection

Implementation delivered locally for review, not published/deployed/accepted or closed by this task.

## Contract and changes

- `chat-pi/src/model-catalog.ts`: explicit server endpoint/key resolver, GET-only discovery, immutable ID projection, one bounded TTL snapshot, response/model/deadline limits, shared ordinary loads with independent caller cancellation, explicit refresh and generation guards. Auth/errors invalidate stale cache; SDK errors preserve allowlisted technical codes without provider causes/messages; no inferred capabilities, redirects, automatic retry or OpenAI fallback.
- `chat-pi/src/model-resolution.ts`: match discovered IDs to reviewed server profiles, bind provider/API/endpoint, allow only declared reasoning levels and reject `samplingParams.model`, `.reasoning` and `.reasoning_effort`. New discovered IDs can use an explicit profile builder without a second static ID list. Unknown capabilities refuse. Profile lookup can be cancelled; metadata excludes keys/endpoints/headers/configuration.
- Factory/contracts/exports: optional per-request resolver preserves legacy selection when omitted; an invalid explicit result cannot silently use legacy defaults. Native identity/API/endpoint/thinking are verified, including a per-inference-turn guard against model changes. Pi's native setters persist defaults, so explicit selection uses an in-memory global/project settings overlay instead. Credential/model files stay unchanged.
- Session lifecycle: prepare under the exclusive lease for every request, including reused sessions. Switch preserves history; failed preparation releases/invalidates before prompting. SDK owns preparation; generic custom-session owners have a preparation hook. Effective callback runs once per prepared SDK request.
- Public API report, README, minor Changeset, exact tarball inventory and external fixture updated. No dependency/peer upgrade, wire-event format change, frontend route, application integration or business mutation.

## Initial evidence (before watchdog corrections)

- `pnpm check`: PASS (public API, release checks, package/example builds/checks, root typecheck).
- `pnpm test`: all executed suites pass; **56/56 chat-pi** (27 existing + 29 new). Other packages/examples also pass. Root suite **134 pass / 136 total**: both dev-command teardown smokes are skipped because **port 3201 already belongs to a developer session**, not a model-test omission. That session was not interrupted.
- Strict TypeScript check of all three new test files: PASS.
- `pnpm build`: PASS, including Next.js production build.
- `pnpm packages:consumer`: PASS with installed tarballs, minimum AI SDK **7.0.26** and then-current latest **7.0.31**, Pi **0.84.1**. Checks content inventory, TypeScript and execution of new catalog/resolver/metadata exports without workspace aliases.
- Frozen `chat-pi` source/test copy: **56/56**, with source/fixture hashes checked against current task files. Installed dependencies are reused read-only, not an independently installed dependency graph.
- Native SDK + loopback fake Clover: exact selected new ID reaches POST Responses instead of configured default; safe metadata; two requests reuse a conversation with model change; stale selection produces no further POST; global/project defaults, models and synthetic auth file remain unchanged. Unsupported/clamped reasoning, invalid explicit resolver and a native extension switching models before inference are refused.
- Catalog tests: additions/removals/empty list, TTL/refresh, 401/403/429/500, malformed/oversized/truncated payload, duplicate IDs, private fields/canary ID, missing credentials, deadline/cancellation (including stalled injection), stale generation and unsafe configuration.
- Resolution tests: unknown profiles, provider/ID/API/endpoint mismatch, explicit reasoning levels, safe copies/metadata, profile errors and cancelled stalled profile lookup.

Logs: `/tmp/sdk42-check-delivery.log`, `/tmp/sdk42-tests-final-complete.log`, `/tmp/sdk42-consumer-latest.log`, `/tmp/sdk42-build.log`, `/tmp/sdk42-frozen-tests.log`. Scope/file digests: `/tmp/sdk42-evidence.json`. Temporary evidence may disappear; this report preserves scope and limits.

## Failures retained and corrected

A later combined validation command reached its orchestration deadline while rebuilding the shared checkout. Checks had completed; no test failure was established by that timeout. Final package tests were then verified both sequentially and with normal parallel workers, and the complete `pnpm test` rerun and current tarball matrix pass. Logs of incomplete batches are not represented as successful runs.

The first native fixture used the wrong executor invocation/identity fields and omitted required store TTL; that leaked its loopback fixture and timed out. Corrected using existing exported contracts; later fixtures/tests pass, and no test process remains. An initial guard used `streamFn` rather than the actual public `Agent.streamFunction`; strict compilation rejected it, and the installed declaration was consulted before correction. No casts to bypass native type safety.

API Extractor could not follow a public indexed type through the upstream Pi SDK into its provider JSON declarations. Public model/thinking types now use a structural, compiler-verified Pi-compatible contract; no extractor rule was disabled and its normal check passes. Optional registered-model fields survive copies, but the documented public construction surface is intentionally bounded.

The existing tarball checker omitted `chat-core`'s already exported `screen` files. Added the three exact expected files alongside six new chat-pi files; content equality remains strict. No core implementation was changed to address this baseline inventory omission.

## Watchdog corrections — local, not published

Two reproduced bugs were repaired after the initial review:

- Ordinary concurrent cache misses previously started separate generations and rejected valid readers. They now share one load/snapshot within the catalog instance. Each caller owns its cancellation; transport is aborted only when nobody remains. Explicit refresh still supersedes old generations; failed/timed-out/cancelled loads are not retained and late responses cannot repopulate the cache.
- A reasoning sampling override could make an `off` selection send `high` despite a non-reasoning profile. Reserved selection controls are now rejected by resolution/metadata validation, custom factory selections and reused-session switches, and native per-turn guards. Other sampling parameters remain supported; explicit `thinkingLevelMap` remains the reasoning mapping mechanism.

Repair validation: **66/66 chat-pi** (all original 56 + ten new regression tests), strict TypeScript checking of the three model-test files, `pnpm check` (including API/release/consumer-contract checks), `pnpm packages:consumer` (minimum/latest AI SDK tarballs), and `git diff --check` pass. Native fake-Clover tests assert outgoing `low`/`high` efforts, no reasoning field for the non-reasoning `off` selection, and zero POSTs for contradictory custom/extension selections. Catalog tests cover cold/expired fan-in, independent/all-caller cancellation, shared failure/timeout and retry, explicit supersession and late-result protection.

Logs: `/tmp/sdk42-repair-check.log`, `/tmp/sdk42-repair-tests-final.log`, `/tmp/sdk42-repair-consumer.log`. Updated hashes: `/tmp/sdk42-repair-evidence.json`; the original `/tmp/sdk42-evidence.json` remains historical evidence, not a pin for the corrected files. The concurrent #46 commit moved HEAD during this work; no branch/index operation or publication was performed by the repair.

## Boundaries and remaining acceptance

This is SDK/library verification with fictional credentials/data and a fake provider, **not evidence that the live Clover catalog or every discovered ID supports Responses**. Source facts: installed Pi 0.84.1 docs/types/implementation and official [GET models reference](https://developers.openai.com/api/reference/resources/models/methods/list). The earlier platform.openai.com docs URL was blocked; the current developers.openai.com reference was read successfully.

A caller supplies operator-owned endpoint/credentials and an explicit capability source. Catalog TTL does not prove immediate remote health/auth or internal proxy aliases. Async profile lookup without a caller abort signal is application-owned. Safe metadata reports selected native/API identity, not the proxy's internal provider routing. Owner extensions remain trusted executable code, not a sandbox boundary.

The shared checkout contains concurrent #46 consumer-delivery work and Factory/configuration edits. They were preserved and are **not part of #42's publication scope**. Only the allowlisted files in the evidence manifest belong to this task; no broad staging, branch creation, commit/push, release, claim of another issue, install/reload or deployment occurred. Publication must reread current source/HEAD and reconcile concurrent edits before scoped staging. Human acceptance and any live provider/application/deployment proof remain separate.
