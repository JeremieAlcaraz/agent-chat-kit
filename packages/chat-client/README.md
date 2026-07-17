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
