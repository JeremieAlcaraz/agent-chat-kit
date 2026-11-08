import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ChatMarkdown, ChatMessage, ChatActivityFeed, ChatActionCard, type ChatUiStyle } from "@jeremie/chat-ui";
import { projectChatActionProposal } from "@jeremie/chat-ui/actions";
import { projectChatActivityEvents, projectAiSdkChatActivity } from "@jeremie/chat-ui/activity";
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
  mapPiSessionEvent,
  createCloverModelCatalog,
  createCloverModelResolver,
  modelMetadata,
  type PiChatSession,
  type PiRuntimeEvent,
  type PiSdkModel,
} from "@jeremie/chat-pi";
import type { ModelRuntime } from "@earendil-works/pi-coding-agent";

// Compile against Pi's actual catalog type, including API-specific compatibility options.
type NativeCatalogIsCompatible = ReturnType<ModelRuntime["getModels"]> extends readonly PiSdkModel[] ? true : false;
const nativeCatalogIsCompatible: NativeCatalogIsCompatible = true;
assert.equal(nativeCatalogIsCompatible, true);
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

// Shared UI consumes existing authoritative approval records, not a second mutation protocol.
const draftCard = projectChatActionProposal(draft, { scopeId: "fixture-owned-scope" });
assert.equal(draftCard.status, "pending"); assert.equal(draftCard.reviewable, false);
assert(!JSON.stringify(draftCard).includes('"input"'));
let uiConfirmations = 0;
const historyCard = renderToStaticMarkup(createElement(ChatActionCard, { snapshot: draftCard, onConfirm: () => { uiConfirmations++; } }));
assert.equal(uiConfirmations, 0); assert(!historyCard.includes("<button"));
const appliedCard = projectChatActionProposal(await proposalController.confirm(edited.id, edited.version, humanContext), {
  scopeId: "fixture-owned-scope", selectPresentation: () => ({ title: "Remember reviewed note", summary: "Reviewed synthetic note", result: "Note recorded" }),
});
assert.equal(appliedCard.status, "applied"); assert.notEqual(appliedCard.key, draftCard.key);
const appliedCardHtml = renderToStaticMarkup(createElement(ChatActionCard, { snapshot: appliedCard, interactive: true, onConfirm: () => { uiConfirmations++; } }));
assert.match(appliedCardHtml, /Note recorded/); assert(!appliedCardHtml.includes("<button"));
assert.deepEqual(fakeNotes, ["direct", "tool", "reviewed"]); assert.equal(uiConfirmations, 0);
const pureActionsEntry = await readFile(new URL(import.meta.resolve("@jeremie/chat-ui/actions")), "utf8");
assert(!/from ["']react|from ["']@jeremie\/chat-actions/.test(pureActionsEntry));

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

// Native Pi projection -> portable encoder -> actual AI SDK client reconstruction -> optional UI.
const privateActivityCanary = "PRIVATE-SDK44-CANARY";
const piStart = mapPiSessionEvent({ type: "tool_execution_start", toolCallId: "observed", toolName: "lookup", args: { secret: privateActivityCanary } }, {});
const piUpdate = mapPiSessionEvent({ type: "tool_execution_update", toolCallId: "observed", toolName: "lookup", partialResult: { count: 3, secret: privateActivityCanary } }, {}, { selectToolUpdate: () => ({ count: 3 }) });
const piEnd = mapPiSessionEvent({ type: "tool_execution_end", toolCallId: "observed", toolName: "lookup", result: { count: 4, secret: privateActivityCanary }, isError: false }, {}, { selectToolOutput: () => ({ count: 4 }) });
assert(piStart && piUpdate && piEnd);
let activityRequests = 0, observedPreliminaryStillRunning = false;
const activityObserverErrors: unknown[] = [];
const activitySnapshots: Array<ReturnType<typeof projectAiSdkChatActivity>> = [];
const observedChat = new ObservableChat({
  id: "activity-client-fixture",
  transport: createPortableChatTransport({ api: "http://fixture.invalid/chat", resource: { id: "synthetic" }, fetch: async () => {
    activityRequests++;
    return createAiSdkChatEventResponse({ generateId: () => "activity-message", events: (async function* () {
      yield piStart; await new Promise(resolve => setTimeout(resolve, 10));
      yield piUpdate; await new Promise(resolve => setTimeout(resolve, 10));
      yield piEnd; yield { type: "finish" as const, cancelled: false };
    })() });
  } }),
  onObserverError: error => { activityObserverErrors.push(error); },
  onChange: ({ status, messages }) => {
    const message = messages.find(m => m.role === "assistant");
    if (message) {
      const projected = projectAiSdkChatActivity(message, { runStatus: status === "streaming" ? "running" : "unknown" });
      activitySnapshots.push(projected);
      if (message.parts.some(p => p.type === "dynamic-tool" && p.state === "output-available" && p.preliminary === true)
        && projected.items[0]?.status === "running") observedPreliminaryStillRunning = true;
    }
  },
});
await observedChat.sendMessage({ text: "Synthetic activity" });
assert(activitySnapshots.some(s => s.items[0]?.status === "running"));
assert(observedPreliminaryStillRunning); assert.equal(activityObserverErrors.length, 0);
const activityMessage = observedChat.messages.find(m => m.role === "assistant")!;
const snapshotBefore = JSON.stringify(activityMessage);
assert(!snapshotBefore.includes(privateActivityCanary));
const activity = projectAiSdkChatActivity(activityMessage, { runStatus: "completed", selectPresentation: item => ({ label: "Search records", summary: item.output ? "4 results" : undefined }) });
assert.equal(activity.items[0]?.status, "completed"); assert.equal(activity.items[0]?.summary, "4 results");
const portableActivity = projectChatActivityEvents([piStart, piUpdate, piEnd, { type: "finish", cancelled: false }], { runId: activityMessage.id });
assert.equal(portableActivity.items[0]?.status, "completed"); assert.equal(portableActivity.items[0]?.key, activity.items[0]?.key);
const activityHtml = renderToStaticMarkup(createElement(ChatActivityFeed, { snapshot: activity }));
assert.match(activityHtml, /Search records/); assert(!activityHtml.includes(privateActivityCanary));
assert(!JSON.stringify(activitySnapshots).includes(privateActivityCanary));
for (let i = 0; i < 3; i++) assert.deepEqual(projectAiSdkChatActivity(activityMessage), projectAiSdkChatActivity(structuredClone(activityMessage)));
assert.equal(activityRequests, 1); assert.equal(JSON.stringify(activityMessage), snapshotBefore);
assert(activityMessage.parts.some(p => p.type === "dynamic-tool"));
console.log("external consumer fixture passed");
