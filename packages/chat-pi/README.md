# @jeremie/chat-pi

Server-only Pi SDK implementation of the channel-neutral execution contract from `@jeremie/chat-core`.

The package owns Pi session creation, product `.pi` resource loading, exact tool activation, native-to-portable event projection, cancellation, cleanup, and sanitized terminal failures. It imports no UI framework, Web framework, AI SDK, product domain, or channel transport.

## Usage

```ts
import { createPiSdkChatExecutor } from "@jeremie/chat-pi";

const executor = createPiSdkChatExecutor({
  cwd: "/opt/my-product/current",
  agentDir: "/var/lib/my-product/pi-agent",
  allowedTools: ["project_context", "project_query"],
  buildPrompt: (request: { prompt: string }) => request.prompt,
  onRuntimeEvent(event) {
    // Operator-only observation; sanitize before logging.
  },
});

for await (const event of executor.execute({ prompt: "Summarize the project" })) {
  // Portable ChatStreamEvent; encode it for Web, Telegram, or another channel.
}
```

`allowedTools` is exact and mandatory. An empty array creates a model-only session. Built-in tools are not active unless their names are explicitly listed. Missing configured tools fail session creation instead of silently weakening the product runtime.

## Dynamic Clover models (server-only)

```ts
import { createCloverModelCatalog, createCloverModelResolver } from "@jeremie/chat-pi";

const catalog = createCloverModelCatalog({
  baseUrl: "https://host.tailnet.example/v1", // trusted server configuration
  getApiKey: () => serverCredentials.cloverKey, // existing server-owned key, never a request field
});
const resolver = createCloverModelResolver({
  catalog,
  provider: "clover",
  requiredApi: "openai-responses",
  resolveProfile(id) {
    // Reviewed server registry or profile builder: exact model API/baseUrl/input/token limits.
    // A builder can support new discovered IDs without maintaining a second static ID list.
    // Return undefined when capabilities are unknown; never guess them from a model's name.
    return serverModelProfiles.resolve(id);
  },
});

const executor = createPiSdkChatExecutor<{ modelId: string; prompt: string; abortSignal?: AbortSignal }>({
  cwd: "/opt/my-product/current",
  agentDir: "/var/lib/my-product/pi-agent",
  allowedTools: [],
  resolveModel: request => resolver.resolve({ id: request.modelId }, { signal: request.abortSignal }),
  onModelResolved(info, request) {
    // Safe model identity held by native Pi, not a provider payload. Return via an authorized
    // consumer-owned response/metadata channel; never mutate shared cross-request state.
    reportToAuthorizedRequest(request, info);
  },
  buildPrompt: request => request.prompt,
});
```

`catalog.list()` returns only immutable `{ models: [{ id }], fetchedAt, expiresAt }`. Defaults: 60-second TTL (maximum five minutes), 10-second deadline, 500 entries, 1 MiB response. `list({ refresh: true, signal })` refreshes on demand. Discovery makes only `GET /v1/models`, rejects redirects, never calls inference, and never falls back to public OpenAI. HTTPS is required except for loopback HTTP tests. Errors use bounded `CloverModelError.code` values without provider bodies, URLs, keys, or underlying causes. Empty catalogs are valid; malformed/oversized/truncated catalogs refuse. A failed refresh invalidates this cache rather than advertising stale availability. Concurrent ordinary cache misses share one load and snapshot. Cancellation is per caller; the underlying load is aborted only when no caller still needs it. An explicit refresh starts a newer generation: an older result refuses with `catalog_superseded` and cannot overwrite that refresh. There is no shared credential/global cache or automatic retry.

The endpoint must be operator-owned: do not turn this API into a browser-controlled URL/credential proxy. TTL availability is not an instantaneous provider-health or authorization guarantee. Changes/revocations become visible on expiry or explicit refresh; a later inference error never triggers fallback. The supplied `fetch`/credential resolver are trusted server dependencies; deadlines prevent their late result from entering the cache even if they ignore cancellation.

**Discovery is not capability discovery.** The [OpenAI models contract](https://developers.openai.com/api/reference/resources/models/methods/list) supplies IDs and basic metadata, not reliable protocol/reasoning levels. `resolveProfile` must return `{ model, thinkingLevels? }` from explicit reviewed configuration. It may reuse a registered Pi model, or construct a new model from an explicitly approved capability profile. Provider, exact ID, API and normalized endpoint must match. `thinkingLevels` omission permits only `off`; non-off requires both an explicitly declared level and `model.reasoning`. Native Pi must accept the exact level without clamping. `samplingParams.model`, `samplingParams.reasoning` and `samplingParams.reasoning_effort` overrides are refused, including in custom selections and before inference. Reasoning must use the selected level and explicit `thinkingLevelMap`, not a second sampling override. Cost/token/input metadata remain server configuration, not a promise of free use or capability inferred from the ID.

Configure the same Clover provider and existing key in the private Pi `agentDir`; the catalog does not register providers or write credentials/model files. `resolveModel` is optional: legacy callers keep settings-based model selection. Explicit selection is checked against native Pi state and auth endpoint; mismatch fails instead of accepting Pi's default/fallback. Request-specific model switches use an in-memory settings overlay preserving global/project settings and history, never persisting model/thinking defaults. Reusable SDK executors re-resolve under the exclusive lease **for every request**, including already-created sessions; failed preparation invalidates that lease before prompting. `onModelResolved` runs once per prepared SDK request. Direct factory callers can inspect `session.model` and use `selectModel` with a trusted resolver result.

Only `catalog.list()`, `modelMetadata(selection)` or `session.model` projections are client-safe. **Do not serialize the resolver's native model**, which can contain private headers/configuration. Metadata reports the identity actually selected in Pi and sent to the configured API; it does not prove a proxy's internal upstream alias/routing. Generic custom-session executors expose a lease-held `prepareSession` hook for their owners; the standard SDK executor owns that hook. Portable event formats stay unchanged. UI adoption, browser endpoints/auth, provider registry changes, credentials, package publication and deployment remain consumer-owned separate operations.

Verified against installed Pi **1.4.0** (`sdk.d.ts`, `model-runtime.d.ts`, native `setModel`), the shared Pi contract of infra#866 and the official model-list API. Pi 1.x widens `Model.compat`; `modelMetadata` therefore reads only identity fields.

## Safe event boundary

Text deltas and tool lifecycle metadata are projected to portable events. Tool input, progress, and output are omitted by default. A consumer may expose reviewed JSON-safe subsets with `selectToolInput`, `selectToolUpdate`, and `selectToolOutput`.

Every native Pi event remains available through the operator-only `onRuntimeEvent` callback. Unknown events, thinking deltas, compaction details, provider diagnostics, and raw failures never become client events automatically.

## Session lifecycle

`createPiSdkChatExecutor` remains ephemeral and disposes every session after one run. Use `createPiSdkSessionChatExecutor` when a server needs conversation continuity:

```ts
const sessionStore = createInMemoryPiSessionStore({ ttlMs: 30 * 60 * 1_000 });

const executor = createPiSdkSessionChatExecutor({
  cwd: "/opt/my-product/current",
  agentDir: "/var/lib/my-product/pi-agent",
  allowedTools: ["project_context", "project_query"],
  sessionStore,
  resolveSessionIdentity(request) {
    return {
      actorKey: request.actor.id,
      channelKey: "web",
      conversationKey: request.authorizedConversation.id,
    };
  },
  buildPrompt: (request) => request.prompt,
});
```

Identity components must be authenticated, authorized, server-owned identifiers. They are bounded tokens without path separators—not Pi session IDs or filesystem targets supplied by clients. Actor, channel, and conversation keys jointly isolate sessions. A second run for the same identity fails with `pi_session_busy` instead of entering an unbounded queue.

The in-memory store retains only healthy completed sessions, refreshes their idle TTL, never expires an active run, and invalidates cancelled or failed sessions. Call `sweepExpired()` from an application-owned maintenance schedule and `dispose()` during graceful shutdown. Explicit `delete(identity)` aborts an active run before cleanup.

`PiSessionStore` is pluggable, but its values are live Pi sessions. The built-in implementation is process-local and does not survive a restart. A durable backend must provide its own safe session rehydration and atomic acquisition semantics; serializing live session objects is not supported.

## Cancellation and failures

An aborted ephemeral request calls `session.abort()`, emits one cancelled terminal event, unsubscribes, and disposes the session. Lifecycle-managed cancellation additionally evicts uncertain state so the next message starts from a fresh session. Internal failures map to a generic client error unless the application provides a reviewed `mapError` function.
