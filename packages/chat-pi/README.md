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

## Session boundary

This package currently creates a fresh in-memory Pi session for each execution. Durable conversation identity, concurrency ownership, expiry, and pluggable stores belong to the separate session-lifecycle layer. Model and authentication defaults come from the dedicated `agentDir`; advanced session ownership remains available through the lower-level injectable `createPiChatExecutor` boundary.

## Cancellation and failures

An aborted request calls `session.abort()`, emits one cancelled terminal event, unsubscribes, and disposes the session. Internal failures map to a generic client error unless the application provides a reviewed `mapError` function.
