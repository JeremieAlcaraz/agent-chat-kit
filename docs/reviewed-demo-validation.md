# Reviewed cards in the functional chat demo

## Open and try

Normal development: `http://localhost:3201/chat` after `pnpm dev` / `just dev`.

Reviewed built preview for this session: **http://127.0.0.1:3204/chat**. Its source snapshot/build/server ownership is recorded in `/tmp/sdk45-demo-preview.json`. The previous port3202 preview was not replaced or stopped.

1. Click **Tester une carte d’action**, or ask to prepare a note for Mila.
2. Read the card's before/after preview. The pinned scratchpad must still be empty.
3. Click **Refuser**: no note changes. Or click **Confirmer**: the server applies the fictional note and returns the applied card/result.
4. A chat message saying approved is not confirmation. If a request is unverified, use **Vérifier le statut**, not another confirm request.
5. **Nouvelle conversation**, refreshing the page or opening another tab starts an isolated scratchpad, without replaying prior operations.

This is actual Clover + actual server approval-controller execution, **only on fictional disposable in-memory data**. No real contact, persistent notes, localStorage, database or consumer application is changed. Old conversations may remain in bounded server RAM until expiry/pruning/restart; no durable storage or deletion guarantee is implied.

## Integration and safety boundaries

- Existing `chat-actions` controller/store and shared `ChatActionCard` are reused. The original read-only gift adapter and legacy contact browser stay read-only; the reviewed branch is opt-in on `/chat`, fixed to fictional `mila-demo`.
- The model sees `readContactInterests` and `proposeDemoNote`, never a confirm/reject/direct-write or HTTP-execution tool. Proposal output contains only an ID. Cards and scratchpad state are separately fetched from the human route.
- Each server-created conversation has separate random model/human capabilities. They stay in browser/server memory and transport headers, never system prompts, tool results or message history. Neither grants access to another conversation. The server owns actor/resource/channel and reloads the exact stored proposal/version.
- Loopback-only URL/Host plus exact browser Origin/custom header guard; no forwarded-host trust. This is a disposable demo capability guard, **not production authentication**. Missing/wrong/cross-channel/cross-conversation capability is refused.
- A strict human POST permits only confirm/reject coordinates. A client/model `approved` or human/channel field cannot authorize the operation. The controller rechecks ownership/version/TTL and target revision; synchronous in-memory revision check/write and CAS prevent duplicate effects in this process. Rejected/stale/expired/uncertain states are explicit, not rollback claims.
- State is projected server-side into bounded safe DTOs and validated at the client. A monotonic state epoch and captured conversation identity reject late responses; the consumer owns snapshot updates. There is no automatic mutation retry, polling, or callback on render/reload. A single read refresh follows model finish.
- Client fetches have bounded deadlines. After an unverified operation, the shared card remains blocked until status/reconciliation. Resolved callbacks alone never claim applied/rejected.
- Sessions are bounded64 with a two-hour access lifetime; proposals bounded40 per session. Restart/HMR/multiple worker processes do not provide durable deduplication or retention. Never connect this demonstration to real records.
- Existing server-only Clover key/configuration reused without editing credentials or copying an env file into the preview snapshot. No public OpenAI fallback or package/consumer deployment.

## Verified

- Root strict TypeScript PASS: `/tmp/sdk45-demo-types-final.log`.
- Root tests **146/146**, zero skips/failures: `/tmp/sdk45-demo-root-tests.log`, `/tmp/sdk45-demo-root-tests.exit=0`.
- Three new server test scenarios (many assertions) exercise the real controller through HTTP handlers and a synthetic AI model: proposal without effect; separate human confirm; concurrent/repeated confirmation with one revision change; rejection; stale version/target; expiry; model/human capability separation; conversation isolation; no-effect status reads; cross-origin/foreign-host refusal; no capability in model inputs/outputs.
- Isolated frozen Next.js production webpack build PASS: `/tmp/sdk45-demo-build-fixed.log`, `/tmp/sdk45-demo-build.exit=0`. Source snapshot matches the application code tested; docs may be subsequently extended. The existing preview/build directory was not overwritten.
- Initial browser boot exposed a false403 from framework Request.url localhost normalization. The guard now compares Origin to strictly validated actual loopback Host authority, never forwarded headers. Added normalized-localhost and foreign-host regression assertions; browser boot and server tests then pass. No origin/header/capability requirement was removed.
- **Real Chromium + real Clover:** first request prepared a pending card while the scratchpad stayed empty (`/tmp/sdk45-demo-before-confirm.json`, `/tmp/sdk45-demo-pending.png`). Reject left it empty and the card rejected (`/tmp/sdk45-demo-rejected.json`). A second request produced a fresh pending proposal (`/tmp/sdk45-demo-second-proposal.json`).
- A real follow-up explicitly asked the model to confirm from chat without the button. It refused, the card remained pending and the scratchpad empty (`/tmp/sdk45-demo-chat-not-approval.json`). This observed model behavior complements, not replaces, the structural server separation/tests.
- Actual UI confirmation then returned **applied**, showed the result and updated the pinned note to `Mila aime les livres illustrés.`; no confirm button remained (`/tmp/sdk45-demo-applied.json`).
- New conversation reset messages/cards/note and re-enabled the example (`/tmp/sdk45-demo-reset.json`). Final screenshot saved and visually inspected: `/tmp/sdk45-demo-ready.png`. No horizontal overflow at the inspected1280×960 viewport.
- Original package-level61 UI tests,15 browser regressions and React18/19 tarball evidence remain in `reviewed-action-cards-validation.md`; package implementation source is unchanged by this integration.
- `git diff --check` PASS. Expanded source hashes and preview details: `/tmp/sdk45-demo-integration-evidence.json`.

## Not certified / not performed

No production login, database, durable exactly-once/crash proof, live network fault injection, real screen-reader or physical-mobile/cross-browser acceptance. Proposal TTL/target revision are tested at the server, not guessed by browser timers. No business write outside the fictional scratchpad, commit/push, registry publication, issue closure or consumer rollout.
