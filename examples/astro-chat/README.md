# Astro chat reference application

This example is the second independent framework consumer of the shared chat platform.

```text
vanilla browser client (@jeremie/chat-client)
  → Astro POST endpoint
  → @jeremie/chat-http
  → @jeremie/chat-ai-sdk
  → @jeremie/chat-core
  → Astro-owned authentication, bridge, prompt, and tools
```

## Run

```bash
OPENAI_API_KEY=... pnpm --filter @jeremie/astro-chat-example dev
```

Open <http://localhost:3203>. The browser uses AI SDK's framework-neutral chat runtime rather than React.

## Integration comparison

| Consumer | Server integration | Browser integration | Application-owned concerns |
| --- | --- | --- | --- |
| Next reference | Next route exports the portable HTTP handler | `@ai-sdk/react` UI | gift context, prompt, tools, model |
| Hono reference | thin `createHonoChatHandler()` wrapper | curl/API demonstration | project auth, bridge, prompt, tools, model |
| Astro reference | `APIRoute` delegates its standard `Request` | `@jeremie/chat-client` + vanilla DOM | project auth, bridge, prompt, tools, model |

No Astro type or runtime dependency enters the platform packages.
