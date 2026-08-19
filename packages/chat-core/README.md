# @jeremie/chat-core

Framework-neutral contracts and request preparation for modular AI chat applications.

The package owns adapters, application bridges, plugins, tools, context validation, prompt assembly, and the portable execution-event contract. It intentionally imports no model SDKs or web frameworks.

Plugins are ordered prompt/lifecycle extensions: their names must be unique, they run in array order, and their preparation hooks receive deeply readonly inputs for side-effect-only observation. In v0.1, tools belong to the domain adapter rather than plugins.

Bridges, plugins, prepared requests, and server tools receive portable request metadata and `AbortSignal` cancellation. Tool execution additionally receives the provider-independent tool-call identifier.

```ts
import { defineChatAdapter, defineChatRuntime } from "@jeremie/chat-core";

const runtime = defineChatRuntime({
  bridge: {
    async loadContext({ actor, resource }) {
      // Authenticate/authorize, then load canonical application data.
      return database.projects.findAuthorized(actor.id, resource.projectId);
    },
  },
  adapter: defineChatAdapter({
    id: "project-assistant",
    contextSchema: projectSchema,
    buildSystemPrompt: (project) => `Help with ${project.name}.`,
    tools: {},
  }),
});
```

## Portable execution events

A runtime adapter emits the minimal `ChatStreamEvent` projection needed by channels: text deltas, user-visible activities, sanitized tool lifecycle data, terminal errors, and finish events. The contract does not attempt to enumerate or restrict every native runtime event.

```ts
import type {
  ChatExecutor,
  ChatExtensionEvent,
  ChatStreamEvent,
} from "@jeremie/chat-core";

type PreviewReady = ChatExtensionEvent<
  "project:preview-ready",
  { readonly previewId: string }
>;

type ProjectEvent = ChatStreamEvent<PreviewReady>;
```

Extensions are namespaced and JSON-safe. Raw provider or agent diagnostics must use a separate operator-only observation path rather than a client-facing extension event. Stream order is the `AsyncIterable` order; `error` and `finish` are terminal, and no event may follow them. The portable contract deliberately requires only `text-delta`, not synthetic text start/end events that a runtime may not provide.
