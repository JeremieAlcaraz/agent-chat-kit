import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ChatMarkdown, ChatMessage, type ChatUiStyle } from "@jeremie/chat-ui";
import {
  defineChatAction,
  executeChatAction,
  toChatTool,
  ChatActionError,
  ChatApprovalError,
  createChatApprovalController,
  createMemoryChatProposalStore,
  type ChatActionContext,
} from "@jeremie/chat-actions";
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
  createCloverModelCatalog,
  createCloverModelResolver,
  modelMetadata,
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

const chatStyle: ChatUiStyle = { "--chat-ui-accent": "#4338ca" };
const uiHtml = renderToStaticMarkup(createElement(ChatMessage, {
  role: "assistant", content: "# Shared UI\n\n**Readable**\n\n| Name | Value |\n| --- | --- |\n| Alpha | 42 |",
  theme: "dark", style: chatStyle, collapsible: true,
}));
assert.match(uiHtml, /<h1>Shared UI<\/h1>/); assert.match(uiHtml, /<strong>Readable<\/strong>/); assert.match(uiHtml, /<table>/);
const partialUi = renderToStaticMarkup(createElement(ChatMarkdown, { content: "**Streaming", isStreaming: true }));
assert.match(partialUi, /<strong>Streaming<\/strong>/);
const unsafeUi = renderToStaticMarkup(createElement(ChatMarkdown, { content: "<script>alert(1)</script>\n\n[bad](javascript:evil)\n\n![alt](https://tracking.example/x)" }));
assert(!unsafeUi.includes("<script")); assert(!unsafeUi.includes("<a ")); assert(!unsafeUi.includes("tracking.example"));
const literalUi = renderToStaticMarkup(createElement(ChatMessage, { role: "user", content: "**literal** <img src=x>" }));
assert.match(literalUi, /\*\*literal\*\*/); assert(!literalUi.includes("<img"));
const packedCss = await readFile(new URL(import.meta.resolve("@jeremie/chat-ui/styles.css")), "utf8");
assert.match(packedCss, /\.chat-ui-markdown/); assert.match(packedCss, /:focus-visible/);

type Actor = { id: string };
type Resource = { projectId: string };
type Context = { projectName: string; human?: boolean };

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
type ActionContext = ChatActionContext<Actor, Resource, Context>;
const projectStatusAction = defineChatAction({
  id: "projectStatus", version: 1, kind: "read",
  description: "Read project status on the server.",
  inputSchema: z.object({ detail: z.string().trim().min(1) }),
  outputSchema: z.string(),
  authorize(_input, context: ActionContext) {
    return context.actor.id === "consumer-user" && context.resource.projectId === "apollo";
  },
  execute({ detail }, context: ActionContext) {
    assert.ok(context.operationId);
    serverExecutions.push(detail);
    return `status:${detail}`;
  },
});

// An in-memory mutation proves handler parity, not production approval.
const fakeNotes: string[] = [];
const rememberNote = defineChatAction({
  id: "fakeRememberNote", version: 1, kind: "mutation",
  description: "Store a fake note in memory.",
  inputSchema: z.object({ text: z.string().trim().min(1) }),
  outputSchema: z.object({ count: z.number() }),
  authorize: (_input, context: ActionContext) => context.actor.id === "consumer-user",
  execute({ text }, context) {
    if (context.metadata.expectedRevision !== undefined) assert.equal(context.metadata.expectedRevision, String(fakeNotes.length));
    fakeNotes.push(text);
    return { count: fakeNotes.length };
  },
});
const trustedActionContext: ActionContext = {
  actor: { id: "consumer-user" }, resource: { projectId: "apollo" },
  context: { projectName: "Apollo" }, operationId: "consumer-action-1", metadata: {},
};
const typedActionResult: { count: number } = await executeChatAction(rememberNote, { text: " direct " }, trustedActionContext);
assert.deepEqual(typedActionResult, { count: 1 });
const noteTool = toChatTool(rememberNote);
assert.deepEqual(await noteTool.execute!({ text: " tool " }, {
  actor: trustedActionContext.actor, resource: trustedActionContext.resource,
  context: trustedActionContext.context, toolCallId: "consumer-tool-note", metadata: {},
}), { count: 2 });
assert.deepEqual(fakeNotes, ["direct", "tool"]);
await assert.rejects(executeChatAction(rememberNote, { text: "" }, trustedActionContext),
  (error: unknown) => error instanceof ChatActionError && error.code === "invalid_input");
await assert.rejects(executeChatAction(rememberNote, { text: "forbidden" }, {
  ...trustedActionContext, actor: { id: "other-user" },
}));
assert.equal(fakeNotes.length, 2);

// Optional reviewed controller: JSON input, owned scope, human-only callback, no provider.
const proposalController = createChatApprovalController({
  action: rememberNote, store: createMemoryChatProposalStore(),
  scope: ctx => ({ actorId: ctx.actor.id, resourceId: ctx.resource.projectId, conversationId: "consumer-fixture" }),
  authorizeHuman: ctx => ctx.context.human === true,
  review: input => ({ revision: String(fakeNotes.length), before: [...fakeNotes], after: [...fakeNotes, input.text] }),
});
const draft = await proposalController.propose({ text: " draft " }, trustedActionContext);
assert.equal(fakeNotes.length, 2);
await assert.rejects(proposalController.confirm(draft.id, draft.version, trustedActionContext),
  (error: unknown) => error instanceof ChatApprovalError && error.code === "forbidden");
const humanContext: ActionContext = { ...trustedActionContext, context: { ...trustedActionContext.context, human: true } };
const edited = await proposalController.edit(draft.id, draft.version, { text: " reviewed " }, humanContext);
await assert.rejects(proposalController.confirm(draft.id, draft.version, humanContext));
assert.equal((await proposalController.confirm(edited.id, edited.version, humanContext)).status, "applied");
assert.equal((await proposalController.confirm(edited.id, edited.version, humanContext)).status, "applied");
assert.deepEqual(fakeNotes, ["direct", "tool", "reviewed"]);

const tools = {
  rememberDecision: {
    description: "Remember a project decision in the consuming application.",
    inputSchema: z.object({ decision: z.string() }),
    outputSchema: z.string(),
  },
  projectStatus: toChatTool(projectStatusAction),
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

// New exports/types must survive tarball installation, not just workspace imports.
const externalCatalog = createCloverModelCatalog({
  baseUrl: "https://clover.example/v1",
  getApiKey: () => "synthetic-key",
  fetch: async () => Response.json({ data: [{ id: "fixture-model", private: "not-public" }] }),
});
assert.deepEqual((await externalCatalog.list()).models, [{ id: "fixture-model" }]);
const externalResolver = createCloverModelResolver({
  catalog: externalCatalog,
  provider: "clover",
  requiredApi: "openai-responses",
  resolveProfile: id => ({ model: {
    id, name: id, provider: "clover", api: "openai-responses", baseUrl: "https://clover.example/v1",
    reasoning: false, input: ["text"], contextWindow: 8000, maxTokens: 1000,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  } }),
});
assert.deepEqual(modelMetadata(await externalResolver.resolve({ id: "fixture-model" })), {
  id: "fixture-model", provider: "clover", api: "openai-responses", thinkingLevel: "off",
});

console.log("external consumer fixture passed");
