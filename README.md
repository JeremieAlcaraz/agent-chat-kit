# agent-chat-kit

Building blocks to add an AI agent chat to an existing app — streaming, app context, tools, a chat UI and reviewed actions — without rewriting the agent loop in every project.

The app keeps its data, auth and permissions. The kit brings the shared mechanics, and plugs either a plain model runtime ([Vercel AI SDK](https://ai-sdk.dev)) or a full agent harness ([Pi](https://github.com/badlogic/pi-mono)) behind the same contract. I use it across my own apps (a relationship CRM, a book review tool, a fitness coach…).

## Highlights

- **Framework-neutral core**: `chat-core` imports no framework, UI library or model provider. Next.js, Hono, Astro or any Web `Request`/`Response` runtime can host it.
- **Two runtimes, one event stream**: `chat-ai-sdk` for model calls, `chat-pi` for an agent harness with its own skills, tool allowlist and session lifecycle. Both project into the same portable events.
- **Reviewed actions**: the agent proposes, the human confirms. Action cards show a before/after preview; a chat message saying "approved" confirms nothing.
- **Safe by construction**: the app bridge reloads canonical data on the server, browser state is never trusted as model context, temporary capabilities never reach the prompt.
- **Tested and versioned**: 45 test files, public API checks, changesets, and a release flow that verifies packages before publishing.

## Architecture

```text
Browser UI
  -> chat-client          framework-neutral state and transport (optional)
  -> your endpoint        Next.js, Hono, Astro or any Web runtime
  -> chat-http            portable request / error / stream protocol
  -> runtime adapter
       |-- chat-ai-sdk    Vercel AI SDK model runtime (optional)
       `-- chat-pi        Pi agent runtime (optional)
  -> chat-core            contracts, context loading, prompt and tool assembly
  -> your app bridge      authentication, authorization, canonical data
```

| Package | Role |
|---|---|
| `packages/chat-core` | Contracts for adapters, bridges, plugins and tools; runtime that validates context and assembles prompt and tools |
| `packages/chat-actions` | Define one operation once, run it from an endpoint or expose it as a tool (validate → authorize → execute → validate result) |
| `packages/chat-ai-sdk` | Vercel AI SDK runtime and a model-free UI stream encoder |
| `packages/chat-pi` | Pi agent runtime: session store with leases and expiry, event mapping, cancellation |
| `packages/chat-http` | Portable Web `Request`/`Response` handler |
| `packages/chat-hono` | Thin Hono route adapter |
| `packages/chat-client` | Observable vanilla client and transport |
| `packages/chat-ui` | React messages with safe streaming Markdown, tool activity and themes |

## Add it to your app

You provide:

1. a **bridge** that authenticates, authorizes and loads your canonical data;
2. an **adapter** with context validation, system instructions and tools;
3. optional **plugins** that add prompt sections or read-only observers;
4. your own transport and UI composition.

## Examples

| Path | What it shows |
|---|---|
| `examples/hono-chat` | Hono + Vercel AI SDK runtime (`OPENAI_API_KEY`) |
| `examples/pi-hono-chat` | Hono + Pi agent runtime + streaming UI |
| `examples/astro-chat` | Astro endpoint with the vanilla streaming client |
| `src/` | Next.js reference app: a gift assistant with reviewed action cards |

```bash
pnpm install
pnpm --filter @jeremie/hono-chat-example build
OPENAI_API_KEY=... pnpm --filter @jeremie/hono-chat-example start
```

The packages are published to my private registry, so outside this repository use them from source (pnpm workspace). The Next.js demo targets my private model gateway; the Hono and Astro examples are the easiest place to start.

## License

[MIT](LICENSE)
