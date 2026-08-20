import { createAiSdkChatEventResponse } from "@jeremie/chat-ai-sdk";
import {
  ChatAuthorizationError,
  ChatResourceNotFoundError,
  type ChatExecutor,
} from "@jeremie/chat-core";
import { createHonoChatHandler } from "@jeremie/chat-hono";
import { createChatHttpHandler } from "@jeremie/chat-http";
import {
  createInMemoryPiSessionStore,
  createPiSdkSessionChatExecutor,
  type PiSdkSessionChatExecutorOptions,
} from "@jeremie/chat-pi";
import { join, resolve } from "node:path";
import { Hono } from "hono";
import { z } from "zod";

type Actor = { id: string };
type Resource = { projectId: string };
type PiMessage = {
  role?: unknown;
  parts?: unknown;
};

export type PiHonoRequest = {
  actor: Actor;
  resource: Resource;
  messages: readonly PiMessage[];
  abortSignal?: AbortSignal;
  metadata?: Record<string, unknown>;
};

const projects = new Set(["apollo"]);

function latestUserText(messages: readonly PiMessage[]): string {
  const message = [...messages].reverse().find((candidate) => candidate.role === "user");
  if (!message || !Array.isArray(message.parts)) return "";
  return message.parts
    .map((part) => {
      if (!part || typeof part !== "object") return "";
      const text = (part as { type?: unknown; text?: unknown });
      return text.type === "text" && typeof text.text === "string" ? text.text : "";
    })
    .join(" ")
    .trim();
}

/** Project only the safe text from the reference tool result into the portable stream. */
export function selectReferenceLookupOutput(
  output: unknown,
  context: { toolName: string },
): { text: string } | undefined {
  if (context.toolName !== "reference_lookup" || !output || typeof output !== "object") {
    return undefined;
  }
  const content = (output as { content?: unknown }).content;
  if (!Array.isArray(content)) return undefined;
  const text = content
    .filter((part): part is { type: "text"; text: string } => (
      !!part
      && typeof part === "object"
      && (part as { type?: unknown }).type === "text"
      && typeof (part as { text?: unknown }).text === "string"
    ))
    .map((part) => part.text)
    .join(" ")
    .trim()
    .slice(0, 2_000);
  return text ? { text } : undefined;
}

function createDefaultPiExecutor(options: {
  cwd: string;
  agentDir: string;
}): ChatExecutor<PiHonoRequest> {
  const sessionStore = createInMemoryPiSessionStore({
    ttlMs: 30 * 60 * 1_000,
  });
  const sdkOptions: PiSdkSessionChatExecutorOptions<PiHonoRequest> = {
    cwd: options.cwd,
    agentDir: options.agentDir,
    allowedTools: ["reference_lookup"],
    additionalExtensionPaths: [
      join(options.cwd, ".pi", "extensions", "reference-lookup.ts"),
    ],
    sessionStore,
    resolveSessionIdentity(request) {
      return {
        actorKey: request.actor.id,
        channelKey: "hono-web",
        conversationKey: request.resource.projectId,
      };
    },
    buildPrompt(request) {
      const prompt = latestUserText(request.messages);
      if (!prompt) throw new Error("The request has no user text.");
      return prompt;
    },
    selectToolOutput: selectReferenceLookupOutput,
  };
  return createPiSdkSessionChatExecutor(sdkOptions);
}

/** Create the Hono reference app around an injectable Pi executor. */
export function createPiHonoChatApp(options: {
  executor: ChatExecutor<PiHonoRequest>;
}): Hono {
  const app = new Hono();
  const httpHandler = createChatHttpHandler({
    resourceSchema: z.object({ projectId: z.string().min(1) }),
    resolveActor(request) {
      const id = request.headers.get("x-user-id");
      if (!id) throw new ChatAuthorizationError("Missing x-user-id header.");
      return { id };
    },
    execute: async ({ actor, resource, messages, abortSignal, metadata }) => {
      if (!projects.has(resource.projectId)) {
        throw new ChatResourceNotFoundError(`Project "${resource.projectId}" was not found.`);
      }
      return createAiSdkChatEventResponse({
        events: options.executor.execute({
          actor,
          resource,
          messages: messages as readonly PiMessage[],
          abortSignal,
          metadata,
        }),
      });
    },
  });

  app.get("/health", (context) => context.json({ ok: true }));
  app.post("/api/chat", createHonoChatHandler(httpHandler));
  return app;
}

/** Create the runnable app using the consumer-owned `.pi` extension bundle. */
export function createPiHonoPiApp(options: {
  cwd?: string;
  agentDir: string;
}): Hono {
  const cwd = resolve(options.cwd ?? process.cwd());
  return createPiHonoChatApp({
    executor: createDefaultPiExecutor({ cwd, agentDir: resolve(options.agentDir) }),
  });
}
