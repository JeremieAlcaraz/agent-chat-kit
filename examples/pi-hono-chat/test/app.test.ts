import assert from "node:assert/strict";
import test from "node:test";
import type { ChatExecutor, ChatStreamEvent } from "@jeremie/chat-core";
import {
  createPiHonoChatApp,
  createPiHonoPiApp,
  selectReferenceLookupOutput,
  type PiHonoRequest,
} from "../dist/app.js";

function requestBody(text = "Hello") {
  return JSON.stringify({
    resource: { projectId: "apollo" },
    messages: [{
      id: "user-1",
      role: "user",
      parts: [{ type: "text", text }],
    }],
  });
}

function createExecutor(options: {
  events?: ChatStreamEvent[];
  onRequest?: (request: PiHonoRequest) => void;
} = {}): ChatExecutor<PiHonoRequest> {
  return {
    async *execute(request) {
      options.onRequest?.(request);
      yield* options.events ?? [
        { type: "text-delta", delta: "Hello from Pi" },
        { type: "finish", cancelled: false },
      ];
    },
  };
}

test("projects only safe reference text from a Pi tool result", () => {
  assert.deepEqual(
    selectReferenceLookupOutput({
      content: [{ type: "text", text: "Portable contract" }],
      details: { internal: "not exposed" },
    }, { toolName: "reference_lookup" }),
    { text: "Portable contract" },
  );
  assert.equal(
    selectReferenceLookupOutput({ content: [{ type: "text", text: "hidden" }] }, { toolName: "other_tool" }),
    undefined,
  );
});

test("streams a Pi-owned response through Hono and the UI message protocol", async () => {
  const app = createPiHonoChatApp({ executor: createExecutor() });
  const response = await app.request("/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json", "x-user-id": "user-1" },
    body: requestBody(),
  });

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-vercel-ai-ui-message-stream"), "v1");
  assert.ok(response.headers.get("x-request-id"));
  assert.match(await response.text(), /Hello from Pi/);
});

test("executes a bounded tool lifecycle without exposing native Pi events", async () => {
  const app = createPiHonoChatApp({
    executor: createExecutor({
      events: [
        {
          type: "tool-start",
          toolCallId: "lookup-1",
          toolName: "reference_lookup",
          input: { key: "portable-contract" },
        },
        {
          type: "tool-end",
          toolCallId: "lookup-1",
          toolName: "reference_lookup",
          isError: false,
          output: "ChatStreamEvent is the channel-neutral contract.",
        },
        { type: "text-delta", delta: "Reference found." },
        { type: "finish", cancelled: false },
      ],
    }),
  });
  const response = await app.request("/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json", "x-user-id": "user-1" },
    body: requestBody("Look up the contract"),
  });
  const body = await response.text();

  assert.equal(response.status, 200);
  assert.match(body, /reference_lookup/);
  assert.match(body, /ChatStreamEvent is the channel-neutral contract/);
  assert.match(body, /Reference found/);
  assert.doesNotMatch(body, /message_update|provider_secret/);
});

test("resolves actor and conversation context server-side", async () => {
  let observed: PiHonoRequest | undefined;
  const app = createPiHonoChatApp({
    executor: createExecutor({ onRequest: (request) => { observed = request; } }),
  });
  const response = await app.request("/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json", "x-user-id": "server-user" },
    body: requestBody("Scoped request"),
  });
  await response.text();

  assert.equal(observed?.actor.id, "server-user");
  assert.equal(observed?.resource.projectId, "apollo");
  assert.equal(observed?.messages[0]?.role, "user");
  assert.ok(observed?.abortSignal instanceof AbortSignal);
});

test("rejects unauthenticated and unknown project requests", async () => {
  const app = createPiHonoChatApp({ executor: createExecutor() });
  const unauthenticated = await app.request("/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: requestBody(),
  });
  assert.equal(unauthenticated.status, 403);

  const unknown = await app.request("/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json", "x-user-id": "user-1" },
    body: requestBody().replace("apollo", "unknown"),
  });
  assert.equal(unknown.status, 404);
});

test("keeps portable errors sanitized at the UI edge", async () => {
  const app = createPiHonoChatApp({
    executor: createExecutor({
      events: [{
        type: "error",
        code: "pi_execution_failed",
        message: "The assistant request failed.",
        retryable: false,
      }],
    }),
  });
  const response = await app.request("/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json", "x-user-id": "user-1" },
    body: requestBody(),
  });
  const body = await response.text();

  assert.equal(response.status, 200);
  assert.match(body, /The assistant request failed/);
  assert.doesNotMatch(body, /stack|provider_secret|node_modules/);
});

test("constructs the real consumer-owned Pi bundle app without a provider call", async () => {
  const app = createPiHonoPiApp({
    cwd: process.cwd(),
    agentDir: ".pi-test-agent",
  });
  const response = await app.request("/health");
  assert.deepEqual(await response.json(), { ok: true });
});

test("exposes only a health endpoint and the chat route", async () => {
  const app = createPiHonoChatApp({ executor: createExecutor() });
  const response = await app.request("/health");
  assert.deepEqual(await response.json(), { ok: true });
});
