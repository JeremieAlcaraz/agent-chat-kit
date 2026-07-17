import assert from "node:assert/strict";
import test from "node:test";
import {
  ObservableChat,
  createPortableChatTransport,
} from "@jeremie/chat-client";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { createAstroProjectChatHandler } from "../src/chat/runtime.ts";

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};

function request(headers: Record<string, string> = { "x-user-id": "astro-user" }) {
  return new Request("http://astro.test/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({
      resource: { projectId: "apollo" },
      messages: [{
        id: "user-1",
        role: "user",
        parts: [{ type: "text", text: "What is the project status?" }],
      }],
    }),
  });
}

test("Astro handler streams a server tool result through the portable protocol", async () => {
  const model = new MockLanguageModelV4({
    doStream: [
      {
        stream: simulateReadableStream({
          chunks: [
            {
              type: "tool-call",
              toolCallId: "status-1",
              toolName: "projectStatus",
              input: JSON.stringify({ includeDecisions: true }),
            },
            { type: "finish", finishReason: { unified: "tool-calls", raw: undefined }, usage },
          ],
        }),
      },
      {
        stream: simulateReadableStream({
          chunks: [
            { type: "text-start", id: "text-1" },
            { type: "text-delta", id: "text-1", delta: "Apollo is ready to ship." },
            { type: "text-end", id: "text-1" },
            { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage },
          ],
        }),
      },
    ],
  });
  const response = await createAstroProjectChatHandler({ model })(request());
  const body = await response.text();

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-vercel-ai-ui-message-stream"), "v1");
  assert.equal(model.doStreamCalls.length, 2);
  assert.match(body, /Ship the reusable chat SDK/);
  assert.match(body, /Keep application data behind a bridge/);
  assert.match(body, /Apollo is ready to ship/);
});

test("framework-neutral client streams end to end through the Astro handler", async () => {
  const model = new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: "text-start", id: "text-client" },
          { type: "text-delta", id: "text-client", delta: "End-to-end Astro stream" },
          { type: "text-end", id: "text-client" },
          { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage },
        ],
      }),
    }),
  });
  const handler = createAstroProjectChatHandler({ model });
  const chat = new ObservableChat({
    id: "astro-e2e",
    transport: createPortableChatTransport({
      api: "http://astro.test/api/chat",
      resource: { projectId: "apollo" },
      headers: { "x-user-id": "astro-browser-user" },
      fetch: (input, init) => handler(new Request(input, init)),
    }),
    onChange: () => {},
  });

  await chat.sendMessage({ text: "Stream through Astro" });

  assert.equal(chat.messages.length, 2);
  const textPart = chat.messages[1].parts.find((part) => part.type === "text");
  assert.equal(textPart?.text, "End-to-end Astro stream");
  assert.equal(chat.status, "ready");
});

test("Astro handler keeps authentication in the consuming application", async () => {
  const model = new MockLanguageModelV4({
    doStream: async () => { throw new Error("must not run"); },
  });
  const response = await createAstroProjectChatHandler({ model })(request({}));
  const body = await response.json();

  assert.equal(response.status, 403);
  assert.equal(body.error.code, "forbidden");
});
