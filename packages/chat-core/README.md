# @jeremie/chat-core

Framework-neutral contracts and request preparation for modular AI chat applications.

The package owns adapters, application bridges, plugins, tools, context validation, and prompt assembly. It intentionally imports no model SDKs or web frameworks.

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
