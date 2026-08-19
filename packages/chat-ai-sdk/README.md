# @jeremie/chat-ai-sdk

Vercel AI SDK edge adapters for `@jeremie/chat-core`.

## Encode a runtime-neutral event stream

Use this path when Pi or another runtime already owns the model and tool loop. It invokes no model and executes no tools; it only converts portable events to the official AI SDK UI message protocol.

```ts
return createAiSdkChatEventResponse({
  events: executor.execute(request),
});
```

Text becomes ordered text parts, activities become reconcilable `data-chat-activity` parts, and server tool lifecycles become dynamic AI SDK tool parts. Portable errors retain their reviewed client message and structured `data-chat-error` details. Internal encoder or source failures use a generic client error and are available only through `onError`.

## Existing AI SDK model runtime

The original provider path remains available for current consumers. It validates untrusted UI messages, prepares a request through the neutral application bridge and adapter, translates neutral tool definitions to AI SDK tools, and propagates cancellation/tool-call metadata.

```ts
return createAiSdkUIMessageResponse({
  runtime,
  request: { actor, resource, messages },
  model: openai("gpt-4.1-mini"),
});
```
