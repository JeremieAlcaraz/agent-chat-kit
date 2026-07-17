import assert from "node:assert/strict";
import test from "node:test";
import {
  defineChatAdapter,
  defineChatRuntime,
} from "@jeremie/chat-core";
import {
  simulateReadableStream,
  type UIMessage,
} from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { z } from "zod";
import { createAiSdkUIMessageResponse } from "../dist/index.js";

type Actor = { id: string };
type Resource = { id: string };
type Context = { name: string };

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};

function finish(unified: "stop" | "tool-calls") {
  return {
    type: "finish" as const,
    finishReason: { unified, raw: undefined },
    usage,
  };
}

function textStream(text: string) {
  return {
    stream: simulateReadableStream({
      chunks: [
        { type: "text-start" as const, id: "text-1" },
        { type: "text-delta" as const, id: "text-1", delta: text },
        { type: "text-end" as const, id: "text-1" },
        finish("stop"),
      ],
    }),
  };
}

function createRuntime(options: {
  onServerTool?: (value: string) => void;
  executeServerTool?: (value: string, abortSignal?: AbortSignal) => Promise<string> | string;
} = {}) {
  const tools = {
    clientNote: {
      description: "Save a note in the consuming client.",
      inputSchema: z.object({ note: z.string() }),
      outputSchema: z.string(),
    },
    serverAction: {
      description: "Execute a server action.",
      inputSchema: z.object({ value: z.string() }),
      outputSchema: z.string(),
      execute(
        { value }: { value: string },
        execution: { abortSignal?: AbortSignal },
      ) {
        options.onServerTool?.(value);
        return options.executeServerTool?.(value, execution.abortSignal) ?? `executed:${value}`;
      },
    },
  };

  return defineChatRuntime({
    bridge: { loadContext: () => ({ name: "Apollo" }) },
    adapter: defineChatAdapter<Actor, Resource, Context, UIMessage, typeof tools>({
      id: "streaming-test",
      contextSchema: z.object({ name: z.string() }),
      buildSystemPrompt: (context) => `Help with ${context.name}.`,
      tools,
    }),
  });
}

const userMessage = {
  id: "user-1",
  role: "user",
  parts: [{ type: "text", text: "Hello" }],
};

function request(messages: unknown, abortSignal?: AbortSignal) {
  return {
    actor: { id: "user-1" },
    resource: { id: "apollo" },
    messages,
    abortSignal,
    metadata: { traceId: "trace-1" },
  };
}

test("streams a UI message response without a real provider", async () => {
  const response = await createAiSdkUIMessageResponse({
    runtime: createRuntime(),
    request: request([userMessage]),
    model: new MockLanguageModelV4({ doStream: async () => textStream("Hello from mock") }),
  });

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-vercel-ai-ui-message-stream"), "v1");
  const body = await response.text();
  assert.match(body, /text-delta/);
  assert.match(body, /Hello from mock/);
  assert.match(body, /\[DONE\]/);
});

test("executes a server tool and continues the model loop", async () => {
  const executions: string[] = [];
  const model = new MockLanguageModelV4({
    doStream: [
      {
        stream: simulateReadableStream({
          chunks: [
            {
              type: "tool-call",
              toolCallId: "server-call-1",
              toolName: "serverAction",
              input: JSON.stringify({ value: "sync" }),
            },
            finish("tool-calls"),
          ],
        }),
      },
      textStream("Server action completed"),
    ],
  });

  const response = await createAiSdkUIMessageResponse({
    runtime: createRuntime({ onServerTool: (value) => executions.push(value) }),
    request: request([userMessage]),
    model,
  });
  const body = await response.text();

  assert.deepEqual(executions, ["sync"]);
  assert.equal(model.doStreamCalls.length, 2);
  assert.match(body, /tool-output-available/);
  assert.match(body, /Server action completed/);
});

test("streams a client tool call without executing it on the server", async () => {
  const model = new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          {
            type: "tool-call",
            toolCallId: "client-call-1",
            toolName: "clientNote",
            input: JSON.stringify({ note: "Uses Hono" }),
          },
          finish("tool-calls"),
        ],
      }),
    }),
  });
  const response = await createAiSdkUIMessageResponse({
    runtime: createRuntime(),
    request: request([userMessage]),
    model,
  });
  const body = await response.text();

  assert.equal(model.doStreamCalls.length, 1);
  assert.match(body, /client-call-1/);
  assert.match(body, /tool-input-available/);
});

test("accepts a historical client tool result and continues streaming", async () => {
  const messages = [
    userMessage,
    {
      id: "assistant-1",
      role: "assistant",
      parts: [{
        type: "tool-clientNote",
        toolCallId: "client-call-1",
        state: "output-available",
        input: { note: "Uses Hono" },
        output: "saved",
      }],
    },
  ];
  const model = new MockLanguageModelV4({ doStream: async () => textStream("I remembered it") });
  const response = await createAiSdkUIMessageResponse({
    runtime: createRuntime(),
    request: request(messages),
    model,
  });

  assert.match(await response.text(), /I remembered it/);
  assert.equal(model.doStreamCalls.length, 1);
  assert.equal(model.doStreamCalls[0].prompt.some((message) => message.role === "tool"), true);
});

test("propagates provider failures into the UI stream", async () => {
  const originalConsoleError = console.error;
  console.error = () => {};
  try {
    const response = await createAiSdkUIMessageResponse({
      runtime: createRuntime(),
      request: request([userMessage]),
      model: new MockLanguageModelV4({
        doStream: async () => { throw new Error("provider unavailable"); },
      }),
    });

    assert.match(await response.text(), /error/);
  } finally {
    console.error = originalConsoleError;
  }
});

test("aborts active server tool work when the request disconnects", async () => {
  const controller = new AbortController();
  let started!: () => void;
  const toolStarted = new Promise<void>((resolve) => { started = resolve; });
  let observedSignal: AbortSignal | undefined;
  const model = new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          {
            type: "tool-call",
            toolCallId: "slow-call-1",
            toolName: "serverAction",
            input: JSON.stringify({ value: "slow" }),
          },
          finish("tool-calls"),
        ],
      }),
    }),
  });
  const response = await createAiSdkUIMessageResponse({
    runtime: createRuntime({
      executeServerTool: (_value, abortSignal) => new Promise((_resolve, reject) => {
        observedSignal = abortSignal;
        started();
        abortSignal?.addEventListener("abort", () => {
          reject(abortSignal.reason);
        }, { once: true });
      }),
    }),
    request: request([userMessage], controller.signal),
    model,
  });
  const bodyPromise = response.text();
  await toolStarted;
  controller.abort(new DOMException("Request disconnected.", "AbortError"));
  const body = await bodyPromise;

  assert.equal(observedSignal, controller.signal);
  assert.equal(observedSignal?.aborted, true);
  assert.match(body, /"type":"abort"/);
  assert.match(body, /\[DONE\]/);
});

test("passes request cancellation to the model call", async () => {
  const controller = new AbortController();
  const model = new MockLanguageModelV4({ doStream: async () => textStream("cancel-aware") });
  const response = await createAiSdkUIMessageResponse({
    runtime: createRuntime(),
    request: request([userMessage], controller.signal),
    model,
  });
  await response.text();

  assert.equal(model.doStreamCalls[0].abortSignal, controller.signal);
});
