import assert from "node:assert/strict";
import { test } from "node:test";
import { giftRunOutcome, projectGiftActivity, selectGiftActivity } from "../src/examples/gift-assistant/presentation.ts";
import { createGiftAssistantModel } from "../src/examples/gift-assistant/model.ts";
import { giftAssistantAdapter } from "../src/examples/gift-assistant/adapter.ts";

test("demo outcome requires actual finish evidence; abort/error are not success", () => {
  const base = { isAbort: false, isError: false, isDisconnect: false };
  assert.equal(giftRunOutcome(base), "unknown");
  assert.equal(giftRunOutcome({ ...base, finishReason: "stop" }), "completed");
  assert.equal(giftRunOutcome({ ...base, isAbort: true }), "cancelled");
  assert.equal(giftRunOutcome({ ...base, isDisconnect: true }), "failed");
  assert.equal(giftRunOutcome({ ...base, isError: true }), "failed");
  assert.equal(giftRunOutcome({ ...base, finishReason: "error" }), "failed");
});

test("demo projection omits raw args/private extras/errors and retains interrupted history", () => {
  const message = { id: "one", role: "assistant", parts: [
    { type: "tool-readContactInterests", toolCallId: "call-1", state: "output-available", input: { private: "CANARY" }, output: { interests: ["Illustrated books"], private: "CANARY" } },
    { type: "tool-unknown", toolCallId: "call-2", state: "input-available", input: { private: "CANARY" } },
  ] };
  const original = structuredClone(message);
  const result = projectGiftActivity(message, "cancelled");
  assert.deepEqual(result.items.map(item => item.status), ["completed", "interrupted"]);
  assert.equal(result.items[0].details, "Illustrated books");
  assert.ok(!JSON.stringify(result).includes("CANARY"));
  assert.deepEqual(message, original);
  assert.equal(projectGiftActivity(message).runStatus, "unknown");
  assert.equal(selectGiftActivity({ id: "x", kind: "tool", technicalName: "unknown", status: "failed", error: "CANARY" }), undefined);
});

test("demo tool is read-only and bounded, and the model fails closed without Clover key", async () => {
  assert.deepEqual(Object.keys(giftAssistantAdapter.tools), ["readContactInterests"]);
  const tool = giftAssistantAdapter.tools.readContactInterests;
  assert.deepEqual(await tool.execute({}, { context: { notes: [
    { label: "Interest", detail: "Fictional books" }, { label: "Private", detail: "Not an interest" },
  ] } }), { interests: ["Fictional books"] });
  assert.throws(() => createGiftAssistantModel(undefined), /Clover/);
  assert.throws(() => createGiftAssistantModel(" "), /Clover/);
  assert.equal(createGiftAssistantModel("synthetic-test-key").modelId, "gpt-6-luna");
});

test("demo generate and stream requests only target private Clover with store:false", async () => {
  const requests = [];
  const model = createGiftAssistantModel("synthetic-test-key", async (url, init) => {
    requests.push({ url: String(url), body: JSON.parse(String(init.body)) });
    throw new Error("Synthetic request captured");
  });
  const options = { prompt: [{ role: "user", content: [{ type: "text", text: "Fictional test" }] }] };
  await assert.rejects(() => model.doGenerate(options));
  await assert.rejects(() => model.doStream(options));
  assert.equal(requests.length, 2);
  for (const request of requests) {
    assert.equal(request.url, "https://host.tailnet.example/v1/responses");
    assert.equal(request.body.model, "gpt-6-luna");
    assert.equal(request.body.store, false);
  }
});
