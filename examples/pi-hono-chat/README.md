# Pi + Hono chat reference application

A minimal external-style consumer proving the server-side Pi path without MimiFit or Telegram.

```text
Hono /api/chat
  -> @jeremie/chat-hono
  -> @jeremie/chat-http
  -> @jeremie/chat-pi
  -> consumer-owned .pi/extensions/reference-lookup.ts
  -> @jeremie/chat-ai-sdk (UIMessageStream edge encoder)
  -> browser-compatible SSE
```

The application uses a server-owned `actor + channel + conversation` identity and an in-memory Pi session store. Built-in Pi tools are disabled; only `reference_lookup` from the local `.pi` bundle is allowlisted.

## Run

The Pi SDK needs provider credentials and model configuration in the selected `PI_AGENT_DIR`.

```bash
pnpm --filter @jeremie/pi-hono-chat-example build
PI_AGENT_DIR="$PWD/.pi-agent" pnpm --filter @jeremie/pi-hono-chat-example start
```

The server listens on port `3204` by default. Send a UI message:

```bash
curl -N http://localhost:3204/api/chat \
  -H 'content-type: application/json' \
  -H 'x-user-id: demo-user' \
  -d '{
    "resource": { "projectId": "apollo" },
    "messages": [{
      "id": "user-1",
      "role": "user",
      "parts": [{ "type": "text", "text": "Look up the portable contract" }]
    }]
  }'
```

`PI_EXAMPLE_CWD` can point at another trusted consumer directory, and `PI_AGENT_DIR` selects the server-owned Pi auth/model directory. The client never supplies either path or the session identity.

## Tests

The tests inject a fake Pi executor, so they do not require provider credentials. They cover the Hono route, UI message SSE, bounded tool projection, server-side actor/resource resolution, authentication, unknown resources, and health checks.
