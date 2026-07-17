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
