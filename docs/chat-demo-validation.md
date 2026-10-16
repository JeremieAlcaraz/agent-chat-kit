# Functional Next.js chat demonstration

> Historical SDK44 read-only validation. The later SDK45 reviewed-card integration in `/chat` adds an isolated fictional scratchpad and separate human confirmation route; see [the current demo report](reviewed-demo-validation.md). Original results and limitations below are preserved.

## Purpose and scope

The previous `chat-ui` fixture remains useful for automated rendering/keyboard regressions, but is not a human functional chat recipe: no composer, no live model, and independent synthetic advancement buttons. This integration instead reuses the existing Next.js gift assistant, its canonical server bridge, AI SDK transport/runtime and conversation shell.

Open `/chat` on the normal developer server (port 3201). For this manual review, a separately owned **loopback-only built preview** is running at **http://127.0.0.1:3202/chat**. Its PID and directory are recorded in `/tmp/sdk44-live-demo-server.json`. This is a local preview, not a consumer deployment or enrollment.

- Full-page French entry with fictional Mila; examples or free-form message composer, Send/Stop and New conversation.
- `ChatMessage` supplies literal user text and shared safe accumulated streaming Markdown. Existing AI SDK message parts/history remain intact.
- `ChatActivityFeed` projects each assistant message's actual tool parts; stable message/run/call identity, read-only result disclosure and explicit labels. Only bounded `interests` strings from the reviewed tool are selected, never arbitrary input/output/error JSON.
- The demo's only tool, `readContactInterests`, reads canonical server context. The old automatic `addContactNote` client mutation/automatic continuation is removed from this lab. Existing locally persisted notes are not deleted. No action-card or write-confirmation implementation is included.
- The model explicitly targets `https://host.tailnet.example/v1/responses`, `gpt-6-luna`, `store:false`, matching the existing Astro example's private-provider policy. Missing Clover key fails closed; no OpenAI public fallback. Existing `.env.local` credentials were not edited or emitted to the browser. `.env.example` and root setup instructions now describe Clover.
- Run outcomes are recorded from actual `onFinish` abort/error/disconnect/finish evidence, not inferred from idle. Historical completed activity is preserved during later requests. Cancellation before any assistant fragment now has explicit feedback; received partial text is retained on cancellation after fragments. Stopping receipt does not certify that remote provider execution stopped or that a business operation was rolled back.

## Validation performed

- Four new automated tests: explicit lifecycle outcomes; immutable/allowlisted projection and interrupted history; read-only bounded tool/no-key fail-closed behavior; synthetic generate + stream wire requests exclusively to private Clover with `store:false`.
- **143/143 root tests pass, zero skips**, including persistence and development process lifecycle tests: `/tmp/sdk44-demo-root-tests.log`.
- Strict root TypeScript passes: `/tmp/sdk44-demo-types.log`.
- Package and example checks pass serially: `/tmp/sdk44-demo-package-check.log`, `/tmp/sdk44-demo-example-check.log`. The initial monolithic `pnpm check` exceeded its wrapper timeout after successful package build/API/release/offline consumer-contract/example-build phases; those remaining checks were then completed serially, not counted as an exit-zero monolithic run. `/tmp/sdk44-demo-check.log` preserves that partial run.
- Next.js production build passes via `pnpm exec next build --webpack`: `/tmp/sdk44-demo-next-build.log`. This is not a new Turbopack build certification.
- Real browser + **real Clover**, fictional contact only: first suggested prompt caused one actual read-only tool call, its completed outcome, expandable result and a three-row Markdown table. `/tmp/sdk44-demo-live-proof.json`.
- Actual follow-up request used the existing conversation: two user/two assistant messages, five bullet points, one historic tool row still completed, and its native details still open. `/tmp/sdk44-demo-followup-proof.json`, `/tmp/sdk44-demo-followup-text.json`.
- Built preview: real Send then Stop before the first response fragment, explicit stopped notice, composer enabled again, no busy Markdown and no horizontal overflow. `/tmp/sdk44-demo-cancel-final-proof.json`.
- Initial long-generation stop attempts did not establish post-fragment cancellation acceptance: one finished before the click, another browser batch timed out with uncertain step progress. No failed/uncertain request was automatically replayed. Post-fragment retention has automated projection/render coverage but is **not newly certified against live Clover here**.
- Screenshots from development review: `/tmp/sdk44-chat-demo-start.png`, `/tmp/sdk44-chat-demo-live.png`. The welcome text was subsequently shortened and the scroll-to-latest button given a French accessible label. Final built-preview screenshot is `/tmp/sdk44-chat-demo-ready.png`.
- `git diff --check` passes. No commit/push, issue closure, consumer update, credential rotation or deployment.

## Manual recipe

1. Open `/chat`, leave VoiceOver off unless intentionally reviewing assistive technology.
2. Click **Tester Markdown + outil**. Observe progress, tool result and final table; expand **Voir le résultat**.
3. Ask a follow-up in the composer; the conversation and prior tool outcome must remain intact.
4. Request a long response and press **Arrêter** while it is still running. Check the stopped indication and preservation of received content. A final response that arrived before the click is not a cancellation test.
5. Use **Nouvelle conversation** to reset the in-memory conversation. No contact note should change.

## Limits

This is an AI SDK reference integration, not a Pi-runtime adoption or a dynamic model-selector UI. Model selection remains server-owned and fixed for this demo. No deliberate live provider-error injection, reconnect/reload persistence, real-device or assistive-technology acceptance was performed. Browser reset loses its in-memory conversation. The `/chat` entry uses only the fictional contact; legacy contact browsing remains elsewhere in the reference app. No production authentication/security certification is implied by this local unauthenticated lab.

The previous SDK #44 source and regression evidence remain separately recorded in `tool-activity-validation.md` and `/tmp/sdk44-evidence.json`; the integration adds scope and changes the root dependency lockfile, so that older manifest is historical, not a hash manifest of the expanded current worktree. Current integration scope/hashes are recorded in `/tmp/sdk44-demo-evidence.json`.
