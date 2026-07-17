# Hono chat reference application

A minimal application-owned integration of the shared chat packages.

```text
Hono route
  -> @jeremie/chat-hono
  -> @jeremie/chat-http
  -> @jeremie/chat-ai-sdk
  -> @jeremie/chat-core
  -> project adapter + authenticated bridge
```

Run from the repository root:

```bash
pnpm --filter @jeremie/hono-chat-example build
OPENAI_API_KEY=... pnpm --filter @jeremie/hono-chat-example start
```

Then send:

```bash
curl -N http://localhost:3202/chat \
  -H 'content-type: application/json' \
  -H 'x-user-id: demo-user' \
  -d '{
    "resource": { "projectId": "apollo" },
    "messages": [{
      "id": "user-1",
      "role": "user",
      "parts": [{ "type": "text", "text": "What should we do next?" }]
    }]
  }'
```

The example owns authentication, canonical project loading, prompt, tools, and model selection. Hono only adapts its raw standard `Request` to the portable HTTP handler.
