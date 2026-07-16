# @jeremie/chat-core

Framework-neutral contracts and request preparation for modular AI chat applications.

The package owns adapters, application bridges, plugins, tools, context validation, and prompt assembly. It intentionally has no runtime dependencies and no imports from model SDKs or web frameworks.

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
