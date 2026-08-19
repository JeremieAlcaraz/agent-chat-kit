import assert from "node:assert/strict";
import test from "node:test";
import type { ChatEventStream, PortableChatStreamEvent } from "@jeremie/chat-core";
import { readUIMessageStream, type UIMessageChunk } from "ai";
import {
  createAiSdkChatEventResponse,
  createAiSdkChatEventStream,
  type AiSdkChatEventUIMessage,
} from "../dist/index.js";

function events(...items: PortableChatStreamEvent[]): ChatEventStream {
  return (async function* () {
    yield* items;
  })();
}

async function chunks(stream: ReadableStream<UIMessageChunk>): Promise<UIMessageChunk[]> {
  const result: UIMessageChunk[] = [];
  const reader = stream.getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) return result;
    result.push(value);
  }
}

async function finalMessage(stream: ReadableStream<UIMessageChunk>): Promise<AiSdkChatEventUIMessage> {
  let latest: AiSdkChatEventUIMessage | undefined;
  for await (const message of readUIMessageStream<AiSdkChatEventUIMessage>({ stream })) {
    latest = message;
  }
  assert.ok(latest);
  return latest;
}

test("reconstructs ordered text and reconciled activity with the official reader", async () => {
  const message = await finalMessage(createAiSdkChatEventStream({
    events: events(
      { type: "text-delta", delta: "Before" },
      {
        type: "activity",
        activityId: "retry-1",
        name: "model-retry",
        status: "running",
      },
      {
        type: "activity",
        activityId: "retry-1",
        name: "model-retry",
        status: "completed",
        message: "Recovered",
      },
      { type: "text-delta", delta: "After" },
      { type: "finish", cancelled: false, reason: "stop" },
    ),
    generateId: () => "assistant-1",
  }));

  assert.equal(message.id, "assistant-1");
  assert.deepEqual(message.parts, [
    { type: "text", text: "Before", state: "done", providerMetadata: undefined },
    {
      type: "data-chat-activity",
      id: "retry-1",
      data: {
        activityId: "retry-1",
        name: "model-retry",
        status: "completed",
        message: "Recovered",
      },
    },
    { type: "text", text: "After", state: "done", providerMetadata: undefined },
  ]);
});

test("reconstructs dynamic tool input, preliminary updates, and final output", async () => {
  const stream = createAiSdkChatEventStream({
    events: events(
      {
        type: "tool-start",
        toolCallId: "call-1",
        toolName: "lookup",
        input: { query: "Apollo" },
      },
      {
        type: "tool-update",
        toolCallId: "call-1",
        toolName: "lookup",
        update: { progress: 50 },
      },
      {
        type: "tool-end",
        toolCallId: "call-1",
        toolName: "lookup",
        isError: false,
        output: { answer: 42 },
      },
      { type: "finish", cancelled: false },
    ),
  });
  const emitted = await chunks(stream);

  assert.equal(emitted.some((chunk) => (
    chunk.type === "tool-output-available" && chunk.preliminary === true
  )), true);

  const message = await finalMessage(createAiSdkChatEventStream({
    events: events(
      {
        type: "tool-start",
        toolCallId: "call-1",
        toolName: "lookup",
        input: { query: "Apollo" },
      },
      {
        type: "tool-update",
        toolCallId: "call-1",
        toolName: "lookup",
        update: { progress: 50 },
      },
      {
        type: "tool-end",
        toolCallId: "call-1",
        toolName: "lookup",
        isError: false,
        output: { answer: 42 },
      },
      { type: "finish", cancelled: false },
    ),
  }));
  assert.equal(message.parts.length, 1);
  const part = message.parts[0];
  assert.equal(part.type, "dynamic-tool");
  if (part.type !== "dynamic-tool") return;
  assert.equal(part.toolName, "lookup");
  assert.equal(part.toolCallId, "call-1");
  assert.equal(part.state, "output-available");
  assert.deepEqual(part.input, { query: "Apollo" });
  assert.deepEqual(part.output, { answer: 42 });
  assert.equal(part.preliminary, false);
  assert.equal(part.providerExecuted, true);
});

test("maps reviewed tool failures to dynamic tool error parts", async () => {
  const message = await finalMessage(createAiSdkChatEventStream({
    events: events(
      {
        type: "tool-start",
        toolCallId: "failed-1",
        toolName: "lookup",
        input: { query: "Apollo" },
      },
      {
        type: "tool-end",
        toolCallId: "failed-1",
        toolName: "lookup",
        isError: true,
        output: "The lookup could not be completed.",
      },
      { type: "finish", cancelled: false },
    ),
  }));
  const part = message.parts[0];

  assert.equal(part.type, "dynamic-tool");
  if (part.type !== "dynamic-tool") return;
  assert.equal(part.state, "output-error");
  assert.equal(part.errorText, "The lookup could not be completed.");
});

test("marks tools complete without inventing omitted private payloads", async () => {
  const message = await finalMessage(createAiSdkChatEventStream({
    events: events(
      { type: "tool-start", toolCallId: "private-1", toolName: "privateLookup" },
      {
        type: "tool-end",
        toolCallId: "private-1",
        toolName: "privateLookup",
        isError: false,
      },
      { type: "finish", cancelled: false },
    ),
  }));
  const part = message.parts[0];

  assert.equal(part.type, "dynamic-tool");
  if (part.type !== "dynamic-tool") return;
  assert.equal(part.input, undefined);
  assert.equal(part.output, null);
});

test("streams sanitized portable failures without exposing encoder diagnostics", async () => {
  const emitted = await chunks(createAiSdkChatEventStream({
    events: events({
      type: "error",
      code: "temporarily_unavailable",
      message: "Please retry shortly.",
      retryable: true,
    }),
  }));

  assert.deepEqual(emitted.slice(-2), [
    {
      type: "data-chat-error",
      id: "chat-error",
      data: {
        code: "temporarily_unavailable",
        message: "Please retry shortly.",
        retryable: true,
      },
    },
    { type: "error", errorText: "Please retry shortly." },
  ]);
});

test("converts source failures and missing terminals to a generic client error", async () => {
  const observed: unknown[] = [];
  const broken: ChatEventStream = (async function* () {
    yield { type: "text-delta" as const, delta: "partial" };
    throw new Error("secret provider diagnostic");
  })();
  const emitted = await chunks(createAiSdkChatEventStream({
    events: broken,
    onError: (error) => observed.push(error),
  }));

  assert.equal(observed.length, 1);
  assert.match(String(observed[0]), /secret provider diagnostic/);
  assert.deepEqual(emitted.slice(-2), [
    { type: "text-end", id: "text-1" },
    { type: "error", errorText: "The assistant stream failed." },
  ]);
  assert.doesNotMatch(JSON.stringify(emitted), /secret provider diagnostic/);

  const unterminated = await chunks(createAiSdkChatEventStream({
    events: events({ type: "text-delta", delta: "partial" }),
  }));
  assert.equal(unterminated.at(-1)?.type, "error");
});

test("maps cancellation to abort and does not append finish", async () => {
  const emitted = await chunks(createAiSdkChatEventStream({
    events: events(
      { type: "text-delta", delta: "partial" },
      { type: "finish", cancelled: true, reason: "client-abort" },
    ),
  }));

  assert.deepEqual(emitted.slice(-2), [
    { type: "text-end", id: "text-1" },
    { type: "abort", reason: "client-abort" },
  ]);
  assert.equal(emitted.some((chunk) => chunk.type === "finish"), false);
});

test("creates an official SSE response without invoking a model", async () => {
  const response = createAiSdkChatEventResponse({
    events: events(
      { type: "text-delta", delta: "Hello from Pi" },
      { type: "finish", cancelled: false },
    ),
    responseInit: { status: 202, headers: { "x-trace-id": "trace-1" } },
  });
  const body = await response.text();

  assert.equal(response.status, 202);
  assert.equal(response.headers.get("x-vercel-ai-ui-message-stream"), "v1");
  assert.equal(response.headers.get("x-trace-id"), "trace-1");
  assert.match(body, /Hello from Pi/);
  assert.match(body, /\[DONE\]/);
});
