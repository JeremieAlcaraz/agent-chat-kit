import assert from "node:assert/strict";
import test from "node:test";
import {
  isTerminalChatStreamEvent,
  type ChatExecutionRequest,
  type ChatExtensionEvent,
  type ChatExecutor,
  type ChatStreamEvent,
  type PortableChatStreamEvent,
} from "../dist/index.js";

test("represents an ordered portable text and tool lifecycle", () => {
  const events = [
    { type: "text-delta", delta: "Let me check. " },
    {
      type: "tool-start",
      toolCallId: "call-1",
      toolName: "lookupProject",
      input: { projectId: "project-1" },
    },
    {
      type: "tool-update",
      toolCallId: "call-1",
      toolName: "lookupProject",
      update: { status: "loading" },
    },
    {
      type: "tool-end",
      toolCallId: "call-1",
      toolName: "lookupProject",
      isError: false,
      output: { title: "Apollo" },
    },
    { type: "text-delta", delta: "Apollo is ready." },
    { type: "finish", cancelled: false, reason: "completed" },
  ] satisfies PortableChatStreamEvent[];

  assert.deepEqual(events.map((event) => event.type), [
    "text-delta",
    "tool-start",
    "tool-update",
    "tool-end",
    "text-delta",
    "finish",
  ]);
  assert.equal(isTerminalChatStreamEvent(events.at(-1)!), true);
  assert.equal(isTerminalChatStreamEvent(events[0]), false);
});

test("treats sanitized errors and cancellation as terminal events", () => {
  const failure = {
    type: "error",
    code: "provider_unavailable",
    message: "The assistant is temporarily unavailable.",
    retryable: true,
  } satisfies PortableChatStreamEvent;
  const cancellation = {
    type: "finish",
    cancelled: true,
    reason: "client-abort",
  } satisfies PortableChatStreamEvent;

  assert.equal(isTerminalChatStreamEvent(failure), true);
  assert.equal(isTerminalChatStreamEvent(cancellation), true);
  assert.equal("cause" in failure, false);
});

test("accepts typed namespaced extensions without widening the portable core", () => {
  type PreviewReady = ChatExtensionEvent<
    "example:preview-ready",
    { readonly previewId: string }
  >;
  const event = {
    type: "example:preview-ready",
    data: { previewId: "preview-1" },
  } satisfies ChatStreamEvent<PreviewReady>;

  assert.equal(event.type, "example:preview-ready");
  assert.equal(event.data.previewId, "preview-1");
});

test("defines a runtime-neutral async execution port", async () => {
  type Request = ChatExecutionRequest<
    { readonly id: string },
    { readonly projectId: string },
    { readonly role: string; readonly text: string }
  >;
  const executor: ChatExecutor<Request> = {
    async *execute(request) {
      request.abortSignal?.throwIfAborted();
      yield { type: "text-delta", delta: request.messages[0]?.text ?? "" };
      yield { type: "finish", cancelled: false };
    },
  };
  const request: Request = {
    actor: { id: "actor-1" },
    resource: { projectId: "project-1" },
    messages: [{ role: "user", text: "Hello" }],
    metadata: { requestId: "request-1" },
  };
  const events: ChatStreamEvent[] = [];
  for await (const event of executor.execute(request)) events.push(event);

  assert.deepEqual(events, [
    { type: "text-delta", delta: "Hello" },
    { type: "finish", cancelled: false },
  ]);
});
