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
