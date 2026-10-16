# Package matrix

Use the smallest set of layers that matches the application boundary. Packages are composable; none of them owns application authentication, authorization, canonical data, provider credentials, or product-specific tools.

| Package | Role | Use it when | Does not own |
| --- | --- | --- | --- |
| `@jeremie/chat-core` | Channel-neutral contracts, execution requests, portable events, validation, bridges, and tools | Every server integration needs the shared chat contract | Pi, Hono, AI SDK, Telegram, model providers, or product data |
| `@jeremie/chat-actions` | Optional typed actions: validate, authorize, execute; thin projection to core tools | An application endpoint and chat tool share the same operation | Routes, registries, authentication, storage, approval, retries, or UI |
| `@jeremie/chat-pi` | Server-only Pi SDK adapter, session lifecycle, cancellation, tool allowlists, and Pi-to-portable event projection | Pi is the agent runtime and sessions/tools should remain server-owned | Web UI, Hono, Telegram, model credentials, or application authorization |
| `@jeremie/chat-ai-sdk` | AI SDK model runtime and/or encoder from portable events to `UIMessageStream`/SSE | A Web client consumes the AI SDK UI message protocol, or an application uses AI SDK models | The Pi agent loop, HTTP routing, authentication, or product context |
| `@jeremie/chat-http` | Framework-neutral Web `Request`/`Response` parsing, limits, request IDs, errors, and cancellation | The application needs a portable HTTP chat boundary | A framework router, agent runtime, model provider, or UI state |
| `@jeremie/chat-hono` | Thin Hono adapter around `@jeremie/chat-http` | The server is built with Hono | Chat contracts, business logic, authentication, or agent execution |
| `@jeremie/chat-client` | Optional framework-neutral browser transport and observable chat state | A browser UI needs a small client-side state/transport layer without adopting a UI framework | Server sessions, credentials, authorization, or model/tool execution |
| `@jeremie/chat-ui` | Optional React messages, safe streaming Markdown, ordered activity and controlled reviewed-action cards with scoped CSS | A React consumer needs shared accessible presentation | Transport, model choice, server authorization, tool execution/replay, business mutations, or automatic enrollment |

## Common compositions

### Pi agent behind Hono

```text
Hono
  -> chat-hono
  -> chat-http
  -> chat-pi
  -> chat-core
  -> application-owned Pi .pi bundle and authorization
```

Add `chat-ai-sdk` only at the Web edge when the browser expects `UIMessageStream`/SSE:

```text
chat-pi events -> chat-ai-sdk encoder -> browser UI
```

Reference implementation: [`examples/pi-hono-chat/`](../examples/pi-hono-chat/README.md).

### AI SDK model runtime behind Hono

```text
Hono
  -> chat-hono
  -> chat-http
  -> chat-ai-sdk
  -> chat-core
  -> application adapter and bridge
```

Reference implementation: [`examples/hono-chat/`](../examples/hono-chat/README.md).

### Framework-neutral browser client

Add `chat-client` when the browser needs portable observable state and transport. It is optional; a consuming application can use its own UI state and call the HTTP boundary directly.

### Shared React presentation (optional)

Pass accumulated, server-filtered text to `ChatMessage`/`ChatMarkdown` and import `@jeremie/chat-ui/styles.css` once. The package does not require `chat-client` or AI SDK, and adds no React dependency to the core/server packages. See [`chat-ui/README.md`](../packages/chat-ui/README.md). Reviewed proposals can use the React-free `@jeremie/chat-ui/actions` projection and opt-in controlled `ChatActionCard`; authenticated callbacks and actual outcomes remain consumer/server-owned. Adoption into existing apps remains a separate task.

### Shared application actions (optional)

An authenticated endpoint calls `executeChatAction(action, input, serverContext)`;
`toChatTool(action)` projects the same action into a domain adapter's `tools`.
No extra transport or registry is needed. See
[`chat-actions/README.md`](../packages/chat-actions/README.md) and the
[architecture decision](adr/shared-actions.md).

The tool projection executes directly: it does **not** enforce human approval.
Do not expose reviewed live mutations this way; proposal/confirmation is a
separate application boundary (issue #34).

## Rules of thumb

- Start with `chat-core` for the contract.
- Add `chat-actions` only when UI endpoints and tools need a shared operation; do not add it to a model-only chat.
- Add exactly one agent/model runtime: `chat-pi` or `chat-ai-sdk`, unless Pi events are intentionally encoded for a Web UI.
- Add `chat-http` for a framework-neutral HTTP boundary.
- Add `chat-hono` only when the server router is Hono.
- Add `chat-client` only when the browser benefits from the provided framework-neutral state layer.
- Keep authentication, authorization, canonical context, provider credentials, and product tools in the consuming application.

See [`compatibility.md`](compatibility.md) for supported runtime versions and [`releasing.md`](releasing.md) for registry installation.
