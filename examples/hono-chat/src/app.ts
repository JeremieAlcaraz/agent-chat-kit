import { createAiSdkUIMessageResponse } from "@jeremie/chat-ai-sdk";
import {
  ChatAuthorizationError,
  ChatResourceNotFoundError,
  defineChatAdapter,
  defineChatRuntime,
} from "@jeremie/chat-core";
import { createHonoChatHandler } from "@jeremie/chat-hono";
import { createChatHttpHandler } from "@jeremie/chat-http";
import type { LanguageModel, UIMessage } from "ai";
import { Hono } from "hono";
import { z } from "zod";

const projects = new Map([
  ["apollo", { id: "apollo", name: "Apollo", decisions: ["Use the portable HTTP contract."] }],
]);

const projectContextSchema = z.object({
  id: z.string(),
  name: z.string(),
  decisions: z.array(z.string()),
});

type ProjectContext = z.infer<typeof projectContextSchema>;
type Actor = { id: string };
type Resource = { projectId: string };

const tools = {
  rememberDecision: {
    description: "Remember a project decision on the server.",
    inputSchema: z.object({ decision: z.string().min(3) }),
    outputSchema: z.string(),
    execute({ decision }: { decision: string }, execution: { context: ProjectContext; abortSignal?: AbortSignal }) {
      execution.abortSignal?.throwIfAborted();
      return `Recorded for ${execution.context.name}: ${decision}`;
    },
  },
};

const adapter = defineChatAdapter<Actor, Resource, ProjectContext, UIMessage, typeof tools>({
  id: "hono-project-assistant",
  contextSchema: projectContextSchema,
  buildSystemPrompt: (project) => [
    `You help with project ${project.name}.`,
    "Known decisions:",
    ...project.decisions.map((decision) => `- ${decision}`),
  ].join("\n"),
  tools,
});

const runtime = defineChatRuntime({
  adapter,
  bridge: {
    loadContext({ actor, resource, abortSignal }) {
      abortSignal?.throwIfAborted();
      if (!actor.id) throw new ChatAuthorizationError("Missing actor.");
      const project = projects.get(resource.projectId);
      if (!project) throw new ChatResourceNotFoundError(`Project "${resource.projectId}" was not found.`);
      return project;
    },
  },
});

export function createHonoProjectChatApp(options: { model: LanguageModel }) {
  const app = new Hono();
  const httpHandler = createChatHttpHandler({
    resourceSchema: z.object({ projectId: z.string().min(1) }),
    resolveActor(request) {
      const id = request.headers.get("x-user-id");
      if (!id) throw new ChatAuthorizationError("Missing x-user-id header.");
      return { id };
    },
    createMetadata: (request) => ({
      userAgent: request.headers.get("user-agent") ?? "unknown",
    }),
    execute: ({ actor, resource, messages, abortSignal, metadata }) =>
      createAiSdkUIMessageResponse({
        runtime,
        request: { actor, resource, messages, abortSignal, metadata },
        model: options.model,
      }),
  });

  app.get("/health", (context) => context.json({ ok: true }));
  app.post("/chat", createHonoChatHandler(httpHandler));
  return app;
}
