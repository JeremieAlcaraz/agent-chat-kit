import assert from "node:assert/strict";
import {
  defineChatAdapter,
  defineChatRuntime,
  isTerminalChatStreamEvent,
  type ChatExecutionRequest,
  type ChatExecutor,
} from "@jeremie/chat-core";
import {
  createAiSdkChatEventResponse,
  createAiSdkUIMessageResponse,
  prepareAiSdkChat,
} from "@jeremie/chat-ai-sdk";
import {
  createPiChatExecutor,
  type PiChatSession,
  type PiRuntimeEvent,
} from "@jeremie/chat-pi";
import {
  ObservableChat,
  createPortableChatTransport,
} from "@jeremie/chat-client";
import { createHonoChatHandler } from "@jeremie/chat-hono";
import { createChatHttpHandler } from "@jeremie/chat-http";
import {
  simulateReadableStream,
  type UIMessage,
} from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { Hono } from "hono";
import { z } from "zod";

type Actor = { id: string };
type Resource = { projectId: string };
type Context = { projectName: string };

const portableExecutor: ChatExecutor<
  ChatExecutionRequest<Actor, Resource, { readonly text: string }>
> = {
  async *execute(request) {
    yield { type: "text-delta", delta: request.messages[0]?.text ?? "" };
    yield { type: "finish", cancelled: request.abortSignal?.aborted ?? false };
  },
};
const portableEvents = [];
for await (const event of portableExecutor.execute({
  actor: { id: "consumer-user" },
  resource: { projectId: "apollo" },
  messages: [{ text: "portable-event-contract" }],
})) portableEvents.push(event);
assert.equal(portableEvents[0]?.type, "text-delta");
assert.equal(isTerminalChatStreamEvent(portableEvents.at(-1)!), true);

let piListener: ((event: PiRuntimeEvent) => void) | undefined;
const piSession: PiChatSession = {
  subscribe(listener) {
    piListener = listener;
    return () => { piListener = undefined; };
  },
  async prompt(text) {
    assert.equal(text, "Run the Pi lifecycle");
    piListener?.({
      type: "message_update",
      assistantMessageEvent: { type: "text_delta", delta: "Pi lifecycle passed" },
    });
    piListener?.({
      type: "tool_execution_end",
      toolCallId: "consumer-tool-1",
      toolName: "fixture_lookup",
      result: { safe: true },
      isError: false,
    });
  },
  async abort() {},
  dispose() {},
};
const piExecutor = createPiChatExecutor({
  createSession: () => piSession,
  buildPrompt: () => "Run the Pi lifecycle",
  selectToolOutput: (output) => output as { safe: boolean },
});
const piEvents = [];
for await (const event of piExecutor.execute({})) piEvents.push(event);
assert.deepEqual(piEvents, [
  { type: "text-delta", delta: "Pi lifecycle passed" },
  { type: "tool-end", toolCallId: "consumer-tool-1", toolName: "fixture_lookup", isError: false, output: { safe: true } },
  { type: "finish", cancelled: false },
]);

const portableUiResponse = createAiSdkChatEventResponse({
  events: portableExecutor.execute({
    actor: { id: "consumer-user" },
    resource: { projectId: "apollo" },
    messages: [{ text: "portable-to-ui-stream" }],
  }),
});
const portableUiBody = await portableUiResponse.text();
assert.match(portableUiBody, /portable-to-ui-stream/);
assert.match(portableUiBody, /\[DONE\]/);

const serverExecutions: string[] = [];
const tools = {
  rememberDecision: {
    description: "Remember a project decision in the consuming application.",
    inputSchema: z.object({ decision: z.string() }),
    outputSchema: z.string(),
  },
  projectStatus: {
    description: "Read project status on the server.",
    inputSchema: z.object({ detail: z.string() }),
    outputSchema: z.string(),
    execute({ detail }: { detail: string }) {
      serverExecutions.push(detail);
      return `status:${detail}`;
    },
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
assert.deepEqual(Object.keys(result.tools), ["rememberDecision", "projectStatus"]);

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

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};
const model = new MockLanguageModelV4({
  doStream: [
    {
      stream: simulateReadableStream({
        chunks: [
          {
            type: "tool-call",
            toolCallId: "status-call-1",
            toolName: "projectStatus",
            input: JSON.stringify({ detail: "runtime-matrix" }),
          },
          { type: "finish", finishReason: { unified: "tool-calls", raw: undefined }, usage },
        ],
      }),
    },
    {
      stream: simulateReadableStream({
        chunks: [
          { type: "text-start", id: "text-1" },
          { type: "text-delta", id: "text-1", delta: "Matrix runtime passed" },
          { type: "text-end", id: "text-1" },
          { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage },
        ],
      }),
    },
  ],
});
const streamingHandler = createChatHttpHandler({
  resourceSchema: z.object({ projectId: z.string() }),
  resolveActor: () => ({ id: "consumer-user" }),
  execute: ({ actor, resource, messages, abortSignal, metadata }) =>
    createAiSdkUIMessageResponse({
      runtime,
      request: { actor, resource, messages, abortSignal, metadata },
      model,
    }),
});
const browserChat = new ObservableChat({
  id: "consumer-browser-chat",
  transport: createPortableChatTransport({
    api: "http://consumer.test/chat",
    resource: { projectId: "apollo" },
    fetch: (input, init) => streamingHandler(new Request(input, init)),
  }),
  onChange({ status, messages }) {
    const validStatus: "submitted" | "streaming" | "ready" | "error" = status;
    assert.ok(validStatus);
    assert.ok(Array.isArray(messages));
  },
});
await browserChat.sendMessage({ text: "Run compatibility matrix" });
assert.equal(browserChat.status, "ready");
assert.deepEqual(serverExecutions, ["runtime-matrix"]);
const assistantText = browserChat.messages[1].parts.find((part) => part.type === "text");
assert.equal(assistantText?.text, "Matrix runtime passed");
assert.equal(model.doStreamCalls.length, 2);

const clientToolModel = new MockLanguageModelV4({
  doStream: async () => ({
    stream: simulateReadableStream({
      chunks: [
        {
          type: "tool-call",
          toolCallId: "client-call-1",
          toolName: "rememberDecision",
          input: JSON.stringify({ decision: "Keep compatibility portable" }),
        },
        { type: "finish", finishReason: { unified: "tool-calls", raw: undefined }, usage },
      ],
    }),
  }),
});
const clientToolResponse = await createAiSdkUIMessageResponse({
  runtime,
  request: {
    actor: { id: "consumer-user" },
    resource: { projectId: "apollo" },
    messages: [{ id: "client-user", role: "user", parts: [{ type: "text", text: "Remember this" }] }],
  },
  model: clientToolModel,
});
assert.match(await clientToolResponse.text(), /client-call-1/);
assert.equal(clientToolModel.doStreamCalls.length, 1);

const abortController = new AbortController();
const cancellationModel = new MockLanguageModelV4({
  doStream: async () => ({
    stream: simulateReadableStream({
      chunks: [
        { type: "text-start", id: "cancel-text" },
        { type: "text-delta", id: "cancel-text", delta: "cancel-aware" },
        { type: "text-end", id: "cancel-text" },
        { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage },
      ],
    }),
  }),
});
const cancellationResponse = await createAiSdkUIMessageResponse({
  runtime,
  request: {
    actor: { id: "consumer-user" },
    resource: { projectId: "apollo" },
    messages: [{ id: "cancel-user", role: "user", parts: [{ type: "text", text: "Cancel aware" }] }],
    abortSignal: abortController.signal,
  },
  model: cancellationModel,
});
await cancellationResponse.text();
assert.equal(cancellationModel.doStreamCalls[0].abortSignal, abortController.signal);

const originalConsoleError = console.error;
console.error = () => {};
try {
  const providerFailureResponse = await createAiSdkUIMessageResponse({
    runtime,
    request: {
      actor: { id: "consumer-user" },
      resource: { projectId: "apollo" },
      messages: [{ id: "error-user", role: "user", parts: [{ type: "text", text: "Fail safely" }] }],
    },
    model: new MockLanguageModelV4({
      doStream: async () => { throw new Error("matrix provider failure"); },
    }),
  });
  assert.match(await providerFailureResponse.text(), /error/);
} finally {
  console.error = originalConsoleError;
}

console.log("external consumer fixture passed");
