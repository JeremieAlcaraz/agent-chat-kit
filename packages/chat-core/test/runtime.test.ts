import assert from "node:assert/strict";
import test from "node:test";
import {
  ChatAuthorizationError,
  ChatContextValidationError,
  DuplicateChatPluginError,
  defineChatAdapter,
  defineChatRuntime,
  prepareChatRequest,
  type ChatSchema,
} from "../dist/index.js";
import { z } from "zod";

type Context = { projectName: string };
type Resource = { projectId: string };
type Message = { role: string; content: string };

const contextSchema: ChatSchema<Context> = {
  parse(value) {
    if (!value || typeof value !== "object" || !("projectName" in value)) {
      throw new Error("invalid context");
    }
    return value as Context;
  },
};

function createRuntime() {
  const tools = {
    rememberDecision: {
      description: "Remember a project decision.",
      inputSchema: z.object({ decision: z.string() }),
    },
  };

  return defineChatRuntime({
    bridge: {
      loadContext: ({ resource }: { actor: string; resource: Resource }) => ({
        projectName: resource.projectId === "p1" ? "Apollo" : "Unknown",
      }),
    },
    adapter: defineChatAdapter<string, Resource, Context, Message, typeof tools>({
      id: "project-assistant",
      contextSchema,
      buildSystemPrompt: (context) => `Help with ${context.projectName}.`,
      tools,
      plugins: [{
        name: "auditing",
        buildSystemPrompt: () => "Record important changes.",
      }],
    }),
  });
}

test("prepares canonical context, prompts, and tools", async () => {
  const prepared = await prepareChatRequest(createRuntime(), {
    actor: "user-1",
    resource: { projectId: "p1" },
    messages: [{ role: "user", content: "Hello" }],
  });

  assert.equal(prepared.context.projectName, "Apollo");
  assert.equal(prepared.systemPrompt, "Help with Apollo.\n\nRecord important changes.");
  assert.deepEqual(Object.keys(prepared.tools), ["rememberDecision"]);
});

test("propagates abort signals and metadata through bridge and plugins", async () => {
  const runtime = createRuntime();
  const controller = new AbortController();
  const observed: Array<{ signal?: AbortSignal; requestId?: unknown }> = [];
  runtime.bridge.loadContext = ({ abortSignal, metadata }) => {
    observed.push({ signal: abortSignal, requestId: metadata.requestId });
    return { projectName: "Apollo" };
  };
  runtime.adapter.plugins = [{
    name: "observability",
    beforePrepare: ({ abortSignal, metadata }) => {
      observed.push({ signal: abortSignal, requestId: metadata.requestId });
    },
  }];

  const prepared = await prepareChatRequest(runtime, {
    actor: "user-1",
    resource: { projectId: "p1" },
    messages: [],
    abortSignal: controller.signal,
    metadata: { requestId: "request-1" },
  });

  assert.equal(prepared.abortSignal, controller.signal);
  assert.equal(prepared.metadata.requestId, "request-1");
  assert.deepEqual(observed, [
    { signal: controller.signal, requestId: "request-1" },
    { signal: controller.signal, requestId: "request-1" },
  ]);
});

test("lets bridges reject aborted preparation", async () => {
  const runtime = createRuntime();
  const controller = new AbortController();
  controller.abort(new Error("client disconnected"));
  runtime.bridge.loadContext = ({ abortSignal }) => {
    abortSignal?.throwIfAborted();
    return { projectName: "Apollo" };
  };

  await assert.rejects(
    prepareChatRequest(runtime, {
      actor: "user-1",
      resource: { projectId: "p1" },
      messages: [],
      abortSignal: controller.signal,
    }),
    /client disconnected/,
  );
});

test("wraps invalid bridge context", async () => {
  const runtime = createRuntime();
  runtime.bridge.loadContext = () => null;

  await assert.rejects(
    prepareChatRequest(runtime, { actor: "user-1", resource: { projectId: "p1" }, messages: [] }),
    ChatContextValidationError,
  );
});

test("runs plugin observers in deterministic array order", async () => {
  const runtime = createRuntime();
  const calls: string[] = [];
  runtime.adapter.plugins = [
    { name: "first", beforePrepare: () => { calls.push("first"); } },
    { name: "second", beforePrepare: () => { calls.push("second"); } },
  ];

  await prepareChatRequest(runtime, {
    actor: "user-1",
    resource: { projectId: "p1" },
    messages: [],
  });

  assert.deepEqual(calls, ["first", "second"]);
});

test("rejects duplicate plugin names", async () => {
  const runtime = createRuntime();
  runtime.adapter.plugins = [
    { name: "audit" },
    { name: "audit" },
  ];

  await assert.rejects(
    prepareChatRequest(runtime, {
      actor: "user-1",
      resource: { projectId: "p1" },
      messages: [],
    }),
    DuplicateChatPluginError,
  );
});

test("preserves authorization failures from the application bridge", async () => {
  const runtime = createRuntime();
  runtime.bridge.loadContext = () => {
    throw new ChatAuthorizationError("Forbidden");
  };

  await assert.rejects(
    prepareChatRequest(runtime, { actor: "user-1", resource: { projectId: "p1" }, messages: [] }),
    ChatAuthorizationError,
  );
});
