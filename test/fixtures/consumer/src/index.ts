import assert from "node:assert/strict";
import {
  defineChatAdapter,
  defineChatRuntime,
} from "@jeremie/chat-core";
import { prepareAiSdkChat } from "@jeremie/chat-ai-sdk";
import type { UIMessage } from "ai";
import { z } from "zod";

type Actor = { id: string };
type Resource = { projectId: string };
type Context = { projectName: string };

const tools = {
  rememberDecision: {
    description: "Remember a project decision in the consuming application.",
    inputSchema: z.object({ decision: z.string() }),
    outputSchema: z.string(),
  },
};

const adapter = defineChatAdapter<Actor, Resource, Context, UIMessage, typeof tools>({
  id: "consumer-project-assistant",
  contextSchema: z.object({ projectName: z.string() }),
  buildSystemPrompt: (context) => `Help with ${context.projectName}.`,
  tools,
});

const runtime = defineChatRuntime({
  adapter,
  bridge: {
    loadContext({ actor, resource }) {
      assert.equal(actor.id, "consumer-user");
      assert.equal(resource.projectId, "apollo");
      return { projectName: "Apollo" };
    },
  },
});

const result = await prepareAiSdkChat({
  runtime,
  request: {
    actor: { id: "consumer-user" },
    resource: { projectId: "apollo" },
    messages: [{
      id: "message-1",
      role: "user",
      parts: [{ type: "text", text: "What should we do next?" }],
    }],
  },
});

assert.equal(result.prepared.context.projectName, "Apollo");
assert.equal(result.prepared.systemPrompt, "Help with Apollo.");
assert.deepEqual(Object.keys(result.tools), ["rememberDecision"]);

console.log("external consumer fixture passed");
