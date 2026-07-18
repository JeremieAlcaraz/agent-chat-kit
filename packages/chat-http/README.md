# @jeremie/chat-http

Portable HTTP boundary for modular chat applications using standard Web `Request`, `Response`, `Headers`, and `AbortSignal` primitives.

```ts
const handler = createChatHttpHandler({
  resourceSchema,
  resolveActor: authenticateRequest,
  execute: ({ actor, resource, messages, abortSignal, metadata }) =>
    createAiSdkUIMessageResponse({
      runtime,
      request: { actor, resource, messages, abortSignal, metadata },
      model,
    }),
});
```

The handler validates the envelope/resource, forwards cancellation and request metadata, preserves streaming bodies and headers, adds `x-request-id`, and maps portable core errors to JSON HTTP responses.

Requests use this framework-independent envelope:

```json
{
  "resource": { "projectId": "apollo" },
  "messages": []
}
```

Errors use a stable JSON envelope:

```json
{
  "error": {
    "code": "invalid_request",
    "message": "The chat request is invalid.",
    "requestId": "..."
  }
}
```

Built-in mappings cover malformed input (`400`), oversized payloads (`413`), authorization (`403`), missing resources (`404`), client disconnects (`499`), invalid canonical server context (`500`), and unexpected failures (`500`). Internal exception details are not exposed. Applications can add safe domain mappings with `mapError`.

## Production boundaries

The default limits are 1 MiB per JSON body, 100 messages per request, and 128 characters for an incoming request ID. Override them explicitly when needed:

```ts
createChatHttpHandler({
  // ...
  limits: {
    maxBodyBytes: 2_000_000,
    maxMessages: 200,
    maxRequestIdLength: 96,
  },
});
```

Bodies are counted while streaming, not only through `content-length`. Invalid or oversized inbound `x-request-id` values are replaced with a UUID instead of reflected.

Authentication, authorization, CORS, tenant quotas, and rate limiting remain application or edge responsibilities. Apply them before expensive bridge/model work.
