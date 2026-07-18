import assert from "node:assert/strict";
import test from "node:test";
import type { UIMessage } from "ai";
import {
  ObservableChat,
  createPortableChatTransport,
} from "../dist/index.js";

function streamingResponse() {
  const events = [
    { type: "start", messageId: "assistant-1" },
    { type: "start-step" },
    { type: "text-start", id: "text-1" },
    { type: "text-delta", id: "text-1", delta: "Hello from Astro" },
    { type: "text-end", id: "text-1" },
    { type: "finish-step" },
    { type: "finish", finishReason: "stop" },
  ];
  const body = events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("") + "data: [DONE]\n\n";
  return new Response(body, {
    headers: {
      "content-type": "text/event-stream",
      "x-vercel-ai-ui-message-stream": "v1",
    },
  });
}

test("sends the portable resource/messages envelope and observes streaming state", async () => {
  let requestBody: unknown;
  const snapshots: Array<{ status: string; messages: readonly UIMessage[] }> = [];
  const transport = createPortableChatTransport({
    api: "http://chat.test/api/chat",
    resource: { projectId: "apollo" },
    headers: { "x-user-id": "browser-user" },
    fetch: async (_input, init) => {
      requestBody = JSON.parse(String(init?.body));
      return streamingResponse();
    },
  });
  const chat = new ObservableChat({
    id: "browser-chat",
    transport,
    onChange: ({ status, messages }) => snapshots.push({ status, messages }),
  });

  await chat.sendMessage({ text: "Hello" });

  assert.deepEqual(requestBody, {
    resource: { projectId: "apollo" },
    messages: [{
      id: chat.messages[0].id,
      role: "user",
      parts: [{ type: "text", text: "Hello" }],
    }],
  });
  assert.equal(chat.status, "ready");
  assert.equal(chat.messages.length, 2);
  const textPart = chat.messages[1].parts.find((part) => part.type === "text");
  assert.equal(textPart?.text, "Hello from Astro");
  assert.equal(textPart?.state, "done");
  assert.equal(snapshots.some((snapshot) => snapshot.status === "streaming"), true);
});

test("isolates observer failures from chat state transitions", async () => {
  const observerErrors: unknown[] = [];
  const chat = new ObservableChat({
    id: "observer-errors",
    transport: createPortableChatTransport({
      api: "http://chat.test/api/chat",
      resource: { projectId: "apollo" },
      fetch: async () => streamingResponse(),
    }),
    onChange() {
      throw new Error("consumer render failed");
    },
    onObserverError: (error) => observerErrors.push(error),
  });

  await chat.sendMessage({ text: "Continue despite observer failure" });
  await new Promise<void>((resolve) => queueMicrotask(() => resolve()));

  assert.equal(chat.status, "ready");
  assert.equal(chat.messages.length, 2);
  assert.equal(observerErrors.length > 0, true);
  assert.match(String(observerErrors[0]), /consumer render failed/);
});

test("batches reentrant observer mutations deterministically", async () => {
  const messageCounts: number[] = [];
  let reentered = false;
  let chat!: ObservableChat;
  chat = new ObservableChat({
    id: "observer-reentrancy",
    onChange({ messages }) {
      messageCounts.push(messages.length);
      if (!reentered) {
        reentered = true;
        chat.messages = [{ id: "seed", role: "user", parts: [{ type: "text", text: "Seed" }] }];
      }
    },
  });

  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.deepEqual(messageCounts, [0, 1]);
  assert.equal(chat.messages[0].id, "seed");
});

test("merges custom request data without allowing envelope replacement", async () => {
  let requestBody: Record<string, unknown> | undefined;
  const transport = createPortableChatTransport({
    api: "http://chat.test/api/chat",
    body: { staticMetadata: "static" },
    resource: { projectId: "apollo" },
    prepareRequest: ({ requestMetadata }) => ({
      headers: {
        "x-trace-id": String((requestMetadata as { traceId?: string } | undefined)?.traceId),
      },
      body: {
        customMetadata: "custom",
        resource: { projectId: "attacker" },
        messages: "invalid",
      },
    }),
    fetch: async (_input, init) => {
      requestBody = JSON.parse(String(init?.body));
      return streamingResponse();
    },
  });
  const chat = new ObservableChat({
    id: "custom-request",
    transport,
    onChange: () => {},
  });

  await chat.sendMessage(
    { text: "Hello" },
    { body: { perRequestMetadata: "request" }, metadata: { traceId: "trace-1" } },
  );

  assert.equal(requestBody?.staticMetadata, "static");
  assert.equal(requestBody?.perRequestMetadata, "request");
  assert.equal(requestBody?.customMetadata, "custom");
  assert.deepEqual(requestBody?.resource, { projectId: "apollo" });
  assert.equal(Array.isArray(requestBody?.messages), true);
});
