# @jeremie/chat-hono

Thin Hono adapter for `@jeremie/chat-http`.

```ts
import { Hono } from "hono";
import { createHonoChatHandler } from "@jeremie/chat-hono";

const app = new Hono();
app.post("/chat", createHonoChatHandler(portableChatHandler));
```

The package only passes `context.req.raw` to the standard Web `Request` handler. Authentication, domain bridges, model selection, tools, and error policy stay outside the Hono adapter.
