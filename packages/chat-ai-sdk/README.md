# @jeremie/chat-ai-sdk

Vercel AI SDK implementation for `@jeremie/chat-core`.

It validates untrusted UI messages, prepares a request through the neutral application bridge and adapter, translates neutral tool definitions to AI SDK tools, propagates cancellation/tool-call metadata, and returns a standard Web `Response` containing the UI message stream.

```ts
return createAiSdkUIMessageResponse({
  runtime,
  request: { actor, resource, messages },
  model: openai("gpt-4.1-mini"),
});
```
