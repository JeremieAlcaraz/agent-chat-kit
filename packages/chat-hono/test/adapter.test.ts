import assert from "node:assert/strict";
import test from "node:test";
import { Hono } from "hono";
import { createHonoChatHandler } from "../dist/index.js";

test("delegates Hono requests to the portable handler", async () => {
  let observed: Request | undefined;
  const app = new Hono();
  app.post("/chat", createHonoChatHandler(async (request) => {
    observed = request;
    return new Response("data: streamed\n\n", {
      headers: { "content-type": "text/event-stream" },
    });
  }));

  const response = await app.request("/chat", {
    method: "POST",
    headers: { "x-user-id": "user-1" },
    body: JSON.stringify({ resource: { id: "apollo" }, messages: [] }),
  });

  assert.equal(observed instanceof Request, true);
  assert.equal(observed?.headers.get("x-user-id"), "user-1");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "text/event-stream");
  assert.equal(await response.text(), "data: streamed\n\n");
});
