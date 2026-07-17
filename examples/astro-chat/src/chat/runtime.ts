import { createAiSdkUIMessageResponse } from "@jeremie/chat-ai-sdk";
import {
  ChatAuthorizationError,
  ChatResourceNotFoundError,
  defineChatAdapter,
  defineChatRuntime,
} from "@jeremie/chat-core";
import { createChatHttpHandler } from "@jeremie/chat-http";
import type { LanguageModel, UIMessage } from "ai";
import { z } from "zod";

const projects = new Map([
  ["apollo", {
    id: "apollo",
    name: "Apollo",
    milestone: "Ship the reusable chat SDK",
    decisions: ["Keep application data behind a bridge."],
  }],
]);

const projectContextSchema = z.object({
  id: z.string(),
  name: z.string(),
  milestone: z.string(),
  decisions: z.array(z.string()),
});

type ProjectContext = z.infer<typeof projectContextSchema>;
type Actor = { id: string };
type Resource = { projectId: string };

const tools = {
  projectStatus: {
    description: "Read the canonical project milestone from the Astro application.",
    inputSchema: z.object({ includeDecisions: z.boolean().default(false) }),
    outputSchema: z.object({ milestone: z.string(), decisions: z.array(z.string()) }),
    execute(
      { includeDecisions }: { includeDecisions: boolean },
      { context, abortSignal }: { context: ProjectContext; abortSignal?: AbortSignal },
    ) {
      abortSignal?.throwIfAborted();
      return {
        milestone: context.milestone,
        decisions: includeDecisions ? context.decisions : [],
      };
    },
  },
};

const adapter = defineChatAdapter<Actor, Resource, ProjectContext, UIMessage, typeof tools>({
  id: "astro-project-assistant",
  contextSchema: projectContextSchema,
  buildSystemPrompt: (project) => [
    `You help the team deliver ${project.name}.`,
    `Current milestone: ${project.milestone}`,
    "Use projectStatus when the user asks about current delivery status.",
  ].join("\n"),
  tools,
});

const runtime = defineChatRuntime({
  adapter,
  bridge: {
    loadContext({ actor, resource, abortSignal }) {
      abortSignal?.throwIfAborted();
      if (!actor.id) throw new ChatAuthorizationError("Missing actor identity.");
      const project = projects.get(resource.projectId);
      if (!project) throw new ChatResourceNotFoundError("Project lookup failed.");
      return project;
    },
  },
});

export function createAstroProjectChatHandler(options: { model: LanguageModel }) {
  return createChatHttpHandler({
    resourceSchema: z.object({ projectId: z.string().min(1) }),
    resolveActor(request) {
      const id = request.headers.get("x-user-id");
      if (!id) throw new ChatAuthorizationError("Missing x-user-id header.");
      return { id };
    },
    createMetadata: (request) => ({
      integration: "astro",
      userAgent: request.headers.get("user-agent") ?? "unknown",
    }),
    execute: ({ actor, resource, messages, abortSignal, metadata }) =>
      createAiSdkUIMessageResponse({
        runtime,
        request: { actor, resource, messages, abortSignal, metadata },
        model: options.model,
        maxSteps: 3,
      }),
  });
}
