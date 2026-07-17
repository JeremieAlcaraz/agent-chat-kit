import assert from "node:assert/strict";
import {
  defineChatAdapter,
  defineChatRuntime,
} from "@jeremie/chat-core";
import { prepareAiSdkChat } from "@jeremie/chat-ai-sdk";
import {
  ObservableChat,
  createPortableChatTransport,
} from "@jeremie/chat-client";
import { createHonoChatHandler } from "@jeremie/chat-hono";
import { createChatHttpHandler } from "@jeremie/chat-http";
import type { UIMessage } from "ai";
import { Hono } from "hono";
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

const portableHandler = createChatHttpHandler({
  resourceSchema: z.object({ projectId: z.string() }),
  resolveActor: () => ({ id: "consumer-user" }),
  execute: async ({ metadata }) => new Response("stream-ready", {
    headers: { "x-fixture-request-id": String(metadata.requestId) },
  }),
});
const app = new Hono();
app.post("/chat", createHonoChatHandler(portableHandler));
const response = await app.request("/chat", {
  method: "POST",
  headers: { "content-type": "application/json", "x-request-id": "fixture-request" },
  body: JSON.stringify({ resource: { projectId: "apollo" }, messages: [] }),
});
assert.equal(response.status, 200);
assert.equal(response.headers.get("x-request-id"), "fixture-request");
assert.equal(response.headers.get("x-fixture-request-id"), "fixture-request");
assert.equal(await response.text(), "stream-ready");

const browserChat = new ObservableChat({
  id: "consumer-browser-chat",
  transport: createPortableChatTransport({
    api: "/chat",
    resource: { projectId: "apollo" },
  }),
  onChange({ status, messages }) {
    const validStatus: "submitted" | "streaming" | "ready" | "error" = status;
    assert.ok(validStatus);
    assert.ok(Array.isArray(messages));
  },
});
assert.equal(browserChat.status, "ready");

console.log("external consumer fixture passed");
