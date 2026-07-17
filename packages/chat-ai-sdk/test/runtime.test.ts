import assert from "node:assert/strict";
import test from "node:test";
import {
  ChatMessageValidationError,
  defineChatAdapter,
  defineChatRuntime,
  type ChatToolExecutionContext,
  type ChatToolSet,
} from "@jeremie/chat-core";
import type { UIMessage } from "ai";
import { z } from "zod";
import { prepareAiSdkChat, toAiSdkTools } from "../dist/index.js";

type Actor = string;
type Resource = { id: string };
type Context = { name: string };

const definitions = {
  renameProject: {
    description: "Rename the project.",
    inputSchema: z.object({ name: z.string() }),
    execute: (input: { name: string }, execution: { context: Context }) => ({
      input,
      project: execution.context.name,
    }),
  },
  addNote: {
    description: "Add a note in the client.",
    inputSchema: z.object({ note: z.string() }),
    outputSchema: z.string(),
  },
};

type Tools = typeof definitions;

function createRuntime() {
  return defineChatRuntime({
    bridge: {
      loadContext: () => ({ name: "Apollo" }),
    },
    adapter: defineChatAdapter<Actor, Resource, Context, UIMessage, Tools>({
      id: "project-assistant",
      contextSchema: z.object({ name: z.string() }),
      buildSystemPrompt: (context) => `Help with ${context.name}.`,
      tools: definitions,
    }),
  });
}

const userMessage = {
  id: "message-1",
  role: "user",
  parts: [{ type: "text", text: "Hello" }],
};

test("converts neutral tool definitions to AI SDK tools", async () => {
  const tools = toAiSdkTools(definitions, () => ({
    actor: "user-1",
    resource: { id: "project-1" },
    context: { name: "Apollo" },
    metadata: {},
  }));

  assert.equal(tools.renameProject.description, "Rename the project.");
  assert.ok(tools.renameProject.inputSchema);
  assert.deepEqual(
    await tools.renameProject.execute?.(
      { name: "Gemini" },
      { toolCallId: "call-1", messages: [], context: undefined } as never,
    ),
    { input: { name: "Gemini" }, project: "Apollo" },
  );
});

test("propagates abort signal, tool call id, and metadata to server tools", async () => {
  const controller = new AbortController();
  let observed: ChatToolExecutionContext<Actor, Resource, Context> | undefined;
  const serverDefinitions: ChatToolSet<Actor, Resource, Context> = {
    serverAction: {
      description: "Execute a server action.",
      inputSchema: z.object({ value: z.string() }),
      outputSchema: z.string(),
      execute(input, execution) {
        observed = execution;
        return input.value;
      },
    },
  };
  const tools = toAiSdkTools(serverDefinitions, () => ({
    actor: "user-1",
    resource: { id: "project-1" },
    context: { name: "Apollo" },
    abortSignal: controller.signal,
    metadata: { traceId: "trace-1" },
  }));

  await tools.serverAction.execute?.(
    { value: "done" },
    {
      toolCallId: "tool-call-1",
      messages: [],
      abortSignal: controller.signal,
      context: undefined,
    } as never,
  );

  assert.equal(observed?.abortSignal, controller.signal);
  assert.equal(observed?.toolCallId, "tool-call-1");
  assert.equal(observed?.metadata.traceId, "trace-1");
});

test("validates untrusted UI messages before preparation", async () => {
  const result = await prepareAiSdkChat({
    runtime: createRuntime(),
    request: {
      actor: "user-1",
      resource: { id: "project-1" },
      messages: [userMessage],
    },
  });

  assert.equal(result.prepared.messages[0].role, "user");
  assert.equal(result.prepared.context.name, "Apollo");
});

test("rejects malformed message roles", async () => {
  await assert.rejects(
    prepareAiSdkChat({
      runtime: createRuntime(),
      request: {
        actor: "user-1",
        resource: { id: "project-1" },
        messages: [{ ...userMessage, role: "admin" }],
      },
    }),
    ChatMessageValidationError,
  );
});

test("rejects unknown tools and invalid tool inputs or outputs", async () => {
  for (const part of [
    {
      type: "tool-missingTool",
      toolCallId: "call-1",
      state: "input-available",
      input: { value: "x" },
    },
    {
      type: "tool-renameProject",
      toolCallId: "call-2",
      state: "input-available",
      input: { name: 42 },
    },
    {
      type: "tool-addNote",
      toolCallId: "call-3",
      state: "output-available",
      input: { note: "Uses Hono." },
      output: 42,
    },
  ]) {
    await assert.rejects(
      prepareAiSdkChat({
        runtime: createRuntime(),
        request: {
          actor: "user-1",
          resource: { id: "project-1" },
          messages: [{ id: "assistant-1", role: "assistant", parts: [part] }],
        },
      }),
      ChatMessageValidationError,
    );
  }
});

test("accepts valid client-executed tool history", async () => {
  const result = await prepareAiSdkChat({
    runtime: createRuntime(),
    request: {
      actor: "user-1",
      resource: { id: "project-1" },
      messages: [{
        id: "assistant-1",
        role: "assistant",
        parts: [{
          type: "tool-addNote",
          toolCallId: "call-1",
          state: "output-available",
          input: { note: "Uses Hono." },
          output: "Saved",
        }],
      }],
    },
  });

  assert.equal(result.prepared.messages.length, 1);
});
