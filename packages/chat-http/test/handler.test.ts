import assert from "node:assert/strict";
import test from "node:test";
import {
  ChatAuthorizationError,
  ChatContextValidationError,
  ChatMessageValidationError,
  ChatResourceNotFoundError,
} from "@jeremie/chat-core";
import { z } from "zod";
import { createChatHttpHandler } from "../dist/index.js";

const resourceSchema = z.object({ id: z.string() });

function request(body: unknown, init: RequestInit = {}) {
  return new Request("http://localhost/chat", {
    method: "POST",
    headers: { "content-type": "application/json", "x-request-id": "request-1" },
    body: JSON.stringify(body),
    ...init,
  });
}

test("forwards actor, resource, messages, cancellation, and metadata", async () => {
  let observed: Record<string, unknown> | undefined;
  const handler = createChatHttpHandler({
    resourceSchema,
    resolveActor: () => ({ id: "user-1" }),
    createMetadata: () => ({ traceId: "trace-1" }),
    execute: async (input) => {
      observed = input;
      return new Response("stream", {
        headers: { "content-type": "text/event-stream" },
      });
    },
  });
  const incoming = request({ resource: { id: "apollo" }, messages: [] });
  const response = await handler(incoming);

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "text/event-stream");
  assert.equal(response.headers.get("x-request-id"), "request-1");
  assert.equal(await response.text(), "stream");
  assert.deepEqual(observed?.actor, { id: "user-1" });
  assert.deepEqual(observed?.resource, { id: "apollo" });
  assert.deepEqual(observed?.messages, []);
  assert.equal(observed?.abortSignal, incoming.signal);
  assert.deepEqual(observed?.metadata, { traceId: "trace-1", requestId: "request-1" });
});

test("rejects unsupported methods and malformed envelopes", async () => {
  const handler = createChatHttpHandler({
    resourceSchema,
    resolveActor: () => ({ id: "user-1" }),
    execute: async () => new Response("unused"),
  });

  const methodResponse = await handler(new Request("http://localhost/chat", { method: "GET" }));
  assert.equal(methodResponse.status, 405);
  assert.equal(methodResponse.headers.get("allow"), "POST");

  for (const invalidRequest of [
    new Request("http://localhost/chat", { method: "POST", body: "not-json" }),
    request({ resource: { id: 42 }, messages: [] }),
    request({ resource: { id: "apollo" } }),
  ]) {
    const response = await handler(invalidRequest);
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error.code, "invalid_request");
  }
});

test("maps portable chat errors without leaking internal details", async () => {
  const cases = [
    [new ChatMessageValidationError("secret message schema detail"), 400, "invalid_request"],
    [new ChatAuthorizationError("secret auth detail"), 403, "forbidden"],
    [new ChatResourceNotFoundError("secret resource lookup detail"), 404, "resource_not_found"],
    [new ChatContextValidationError("secret schema detail"), 500, "invalid_server_context"],
    [new Error("database password leaked"), 500, "internal_error"],
  ] as const;

  for (const [error, status, code] of cases) {
    const handler = createChatHttpHandler({
      resourceSchema,
      resolveActor: () => ({ id: "user-1" }),
      execute: async () => { throw error; },
    });
    const response = await handler(request({ resource: { id: "apollo" }, messages: [] }));
    const body = await response.json();
    assert.equal(response.status, status);
    assert.equal(body.error.code, code);
    assert.equal(JSON.stringify(body).includes("password"), false);
    assert.equal(JSON.stringify(body).includes("secret"), false);
  }
});

test("maps disconnected requests to a cancellation response", async () => {
  const controller = new AbortController();
  const handler = createChatHttpHandler({
    resourceSchema,
    resolveActor: () => ({ id: "user-1" }),
    execute: async ({ abortSignal }) => {
      controller.abort();
      abortSignal.throwIfAborted();
      return new Response("unused");
    },
  });
  const incoming = request(
    { resource: { id: "apollo" }, messages: [] },
    { signal: controller.signal },
  );
  const response = await handler(incoming);
  assert.equal(response.status, 499);
  assert.equal((await response.json()).error.code, "request_aborted");
});

test("supports application-specific error mapping", async () => {
  const handler = createChatHttpHandler({
    resourceSchema,
    resolveActor: () => ({ id: "user-1" }),
    execute: async () => { throw new Error("rate limited"); },
    mapError: (error) => error instanceof Error && error.message === "rate limited"
      ? { status: 429, code: "rate_limited", message: "Try again later." }
      : undefined,
  });
  const response = await handler(request({ resource: { id: "apollo" }, messages: [] }));
  assert.equal(response.status, 429);
  assert.equal((await response.json()).error.code, "rate_limited");
});
