import assert from "node:assert/strict";
import test from "node:test";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { createHonoProjectChatApp } from "../dist/app.js";

const model = new MockLanguageModelV4({
  doStream: async () => ({
    stream: simulateReadableStream({
      chunks: [
        { type: "text-start", id: "text-1" },
        { type: "text-delta", id: "text-1", delta: "Hello from Hono" },
        { type: "text-end", id: "text-1" },
        {
          type: "finish",
          finishReason: { unified: "stop", raw: undefined },
          usage: {
            inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
            outputTokens: { total: 1, text: 1, reasoning: undefined },
          },
        },
      ],
    }),
  }),
});

function body() {
  return JSON.stringify({
    resource: { projectId: "apollo" },
    messages: [{
      id: "user-1",
      role: "user",
      parts: [{ type: "text", text: "Hello" }],
    }],
  });
}

test("Hono example streams through the portable HTTP handler", async () => {
  const app = createHonoProjectChatApp({ model });
  const response = await app.request("/chat", {
    method: "POST",
    headers: { "content-type": "application/json", "x-user-id": "user-1" },
    body: body(),
  });

  assert.equal(response.status, 200);
  assert.ok(response.headers.get("x-request-id"));
  assert.match(await response.text(), /Hello from Hono/);
});

test("Hono example executes its application-owned server tool", async () => {
  const toolModel = new MockLanguageModelV4({
    doStream: [
      {
        stream: simulateReadableStream({
          chunks: [
            {
              type: "tool-call",
              toolCallId: "decision-1",
              toolName: "rememberDecision",
              input: JSON.stringify({ decision: "Keep Hono thin" }),
            },
            {
              type: "finish",
              finishReason: { unified: "tool-calls", raw: undefined },
              usage: {
                inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
                outputTokens: { total: 1, text: 1, reasoning: undefined },
              },
            },
          ],
        }),
      },
      {
        stream: simulateReadableStream({
          chunks: [
            { type: "text-start", id: "text-2" },
            { type: "text-delta", id: "text-2", delta: "Decision recorded" },
            { type: "text-end", id: "text-2" },
            {
              type: "finish",
              finishReason: { unified: "stop", raw: undefined },
              usage: {
                inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
                outputTokens: { total: 1, text: 1, reasoning: undefined },
              },
            },
          ],
        }),
      },
    ],
  });
  const app = createHonoProjectChatApp({ model: toolModel });
  const response = await app.request("/chat", {
    method: "POST",
    headers: { "content-type": "application/json", "x-user-id": "user-1" },
    body: body(),
  });
  const responseBody = await response.text();

  assert.equal(response.status, 200);
  assert.equal(toolModel.doStreamCalls.length, 2);
  assert.match(responseBody, /Recorded for Apollo: Keep Hono thin/);
  assert.match(responseBody, /Decision recorded/);
});

test("Hono example rejects unauthenticated requests", async () => {
  const app = createHonoProjectChatApp({ model });
  const response = await app.request("/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: body(),
  });
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error.code, "forbidden");
});
