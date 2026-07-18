# @jeremie/chat-client

Framework-neutral browser state and transport for the portable chat protocol.

```ts
import {
  ObservableChat,
  createPortableChatTransport,
} from "@jeremie/chat-client";

const chat = new ObservableChat({
  transport: createPortableChatTransport({
    api: "/api/chat",
    resource: { projectId: "apollo" },
    headers: { authorization: "Bearer …" },
  }),
  onChange({ messages, status }) {
    render(messages, status);
  },
});

await chat.sendMessage({ text: "What should we do next?" });
```

The package has no React, Astro, Hono, or provider dependency. It uses AI SDK's framework-neutral `AbstractChat` and `DefaultChatTransport` behind an `ai >=7.0.26 <8` peer dependency.

## Observer and request guarantees

- State notifications are microtask-batched; `onChange` cannot interrupt AI SDK state transitions.
- Observer failures are sent to `onObserverError` and otherwise logged.
- `prepareRequest` can add headers and body metadata, but the portable `resource` and current `messages` always win.
- Static transport body and per-call `sendMessage(..., { body })` data are preserved.
- Cancellation uses AI SDK's request abort signal. Stream reconnection is not provided by `@jeremie/chat-http`; consumers that implement a resume endpoint may pass `prepareReconnectToStreamRequest`.
