import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import test from "node:test";
import {
  createPiChatExecutor,
  createPiChatExecutorWithSessionProvider,
  type PiChatSession,
  type PiRuntimeEvent,
} from "../dist/index.js";

class FakeSession implements PiChatSession {
  private listener: ((event: PiRuntimeEvent) => void) | undefined;
  abortCalls = 0;
  disposeCalls = 0;
  unsubscribeCalls = 0;
  promptImplementation: (text: string) => Promise<void> = async () => {};

  subscribe(listener: (event: PiRuntimeEvent) => void): () => void {
    this.listener = listener;
    return () => {
      this.unsubscribeCalls += 1;
      this.listener = undefined;
    };
  }

  emit(event: PiRuntimeEvent): void {
    this.listener?.(event);
  }

  prompt(text: string): Promise<void> {
    return this.promptImplementation(text);
  }

  async abort(): Promise<void> {
    this.abortCalls += 1;
  }

  dispose(): void {
    this.disposeCalls += 1;
  }
}

function nativeEvent(value: unknown): PiRuntimeEvent {
  return value as PiRuntimeEvent;
}

test("runs the native prompt lifecycle inside the application request scope", async () => {
  const storage = new AsyncLocalStorage<string>();
  const session = new FakeSession();
  let promptScope: string | undefined;
  let eventScope: string | undefined;
  session.promptImplementation = async () => {
    promptScope = storage.getStore();
    await Promise.resolve();
    eventScope = storage.getStore();
    session.emit(nativeEvent({
      type: "message_update",
      assistantMessageEvent: { type: "text_delta", delta: "scoped" },
    }));
  };
  const executor = createPiChatExecutor({
    createSession: () => session,
    buildPrompt: (request: { prompt: string; scope: string }) => request.prompt,
    runInRequestScope: (request, action) => storage.run(request.scope, action),
  });
  const events = [];
  for await (const event of executor.execute({ prompt: "Hello", scope: "owner-1" })) events.push(event);
  assert.equal(promptScope, "owner-1");
  assert.equal(eventScope, "owner-1");
  assert.equal(storage.getStore(), undefined);
  assert.equal(events.some((event) => event.type === "text-delta"), true);
});

test("streams portable text and tool lifecycles without raw payloads by default", async () => {
  const session = new FakeSession();
  session.promptImplementation = async (text) => {
    assert.equal(text, "Hello");
    session.emit(nativeEvent({
      type: "message_update",
      assistantMessageEvent: { type: "text_delta", delta: "Hi" },
    }));
    session.emit(nativeEvent({
      type: "tool_execution_start",
      toolCallId: "call-1",
      toolName: "lookup",
      args: { secret: "hidden" },
    }));
    session.emit(nativeEvent({
      type: "tool_execution_update",
      toolCallId: "call-1",
      toolName: "lookup",
      partialResult: { secret: "hidden" },
    }));
    session.emit(nativeEvent({
      type: "tool_execution_end",
      toolCallId: "call-1",
      toolName: "lookup",
      result: { secret: "hidden" },
      isError: false,
    }));
  };
  const executor = createPiChatExecutor({
    createSession: () => session,
    buildPrompt: (request: { prompt: string }) => request.prompt,
  });
  const events = [];
  for await (const event of executor.execute({ prompt: "Hello" })) events.push(event);

  assert.deepEqual(events, [
    { type: "text-delta", delta: "Hi" },
    { type: "tool-start", toolCallId: "call-1", toolName: "lookup" },
    { type: "tool-update", toolCallId: "call-1", toolName: "lookup" },
    { type: "tool-end", toolCallId: "call-1", toolName: "lookup", isError: false },
    { type: "finish", cancelled: false },
  ]);
  assert.equal(session.unsubscribeCalls, 1);
  assert.equal(session.disposeCalls, 1);
});

test("exposes only explicitly selected JSON-safe tool data", async () => {
  const session = new FakeSession();
  const observerErrors: unknown[] = [];
  const cyclic: Record<string, unknown> = {};
  cyclic.self = cyclic;
  session.promptImplementation = async () => {
    session.emit(nativeEvent({
      type: "tool_execution_start",
      toolCallId: "call-1",
      toolName: "lookup",
      args: { public: "input" },
    }));
    session.emit(nativeEvent({
      type: "tool_execution_end",
      toolCallId: "call-1",
      toolName: "lookup",
      result: cyclic,
      isError: false,
    }));
  };
  const executor = createPiChatExecutor({
    createSession: () => session,
    buildPrompt: () => "Run",
    selectToolInput: (input) => input as { public: string },
    selectToolOutput: (output) => output as never,
    onObserverError: (error) => observerErrors.push(error),
  });
  const events = [];
  for await (const event of executor.execute({})) events.push(event);

  assert.deepEqual(events[0], {
    type: "tool-start",
    toolCallId: "call-1",
    toolName: "lookup",
    input: { public: "input" },
  });
  assert.deepEqual(events[1], {
    type: "tool-end",
    toolCallId: "call-1",
    toolName: "lookup",
    isError: false,
  });
  assert.equal(observerErrors.length, 1);
});

test("keeps every native event observable while projecting only portable events", async () => {
  const session = new FakeSession();
  const observed: string[] = [];
  session.promptImplementation = async () => {
    session.emit(nativeEvent({ type: "compaction_start", reason: "threshold" }));
    session.emit(nativeEvent({
      type: "message_update",
      assistantMessageEvent: { type: "thinking_delta", delta: "private" },
    }));
    session.emit(nativeEvent({
      type: "message_update",
      assistantMessageEvent: { type: "text_delta", delta: "Visible" },
    }));
  };
  const executor = createPiChatExecutor({
    createSession: () => session,
    buildPrompt: () => "Run",
    onRuntimeEvent: (event) => observed.push(event.type),
  });
  const events = [];
  for await (const event of executor.execute({})) events.push(event);

  assert.deepEqual(observed, ["compaction_start", "message_update", "message_update"]);
  assert.deepEqual(events, [
    { type: "text-delta", delta: "Visible" },
    { type: "finish", cancelled: false },
  ]);
});

test("propagates request cancellation and emits one cancelled terminal", async () => {
  const session = new FakeSession();
  let releasePrompt!: () => void;
  session.promptImplementation = () => new Promise<void>((resolve) => {
    releasePrompt = resolve;
    session.emit(nativeEvent({
      type: "message_update",
      assistantMessageEvent: { type: "text_delta", delta: "Started" },
    }));
  });
  session.abort = async () => {
    session.abortCalls += 1;
    releasePrompt();
  };
  const controller = new AbortController();
  const executor = createPiChatExecutor({
    createSession: () => session,
    buildPrompt: () => "Run",
  });
  const iterator = executor.execute({ abortSignal: controller.signal })[Symbol.asyncIterator]();

  assert.deepEqual((await iterator.next()).value, { type: "text-delta", delta: "Started" });
  controller.abort();
  assert.deepEqual((await iterator.next()).value, {
    type: "finish",
    cancelled: true,
    reason: "client-abort",
  });
  assert.equal((await iterator.next()).done, true);
  assert.equal(session.abortCalls, 1);
  assert.equal(session.disposeCalls, 1);
});

test("fails closed with sanitized errors and disposes sessions", async () => {
  const session = new FakeSession();
  session.promptImplementation = async () => {
    throw new Error("provider secret details");
  };
  const executor = createPiChatExecutor({
    createSession: () => session,
    buildPrompt: () => "Run",
  });
  const events = [];
  for await (const event of executor.execute({})) events.push(event);

  assert.deepEqual(events, [{
    type: "error",
    code: "pi_execution_failed",
    message: "The assistant request failed.",
    retryable: false,
  }]);
  assert.equal(JSON.stringify(events).includes("provider secret"), false);
  assert.equal(session.disposeCalls, 1);
});

test("does not start a prompt when cancellation races with subscription", async () => {
  const controller = new AbortController();
  const session = new FakeSession();
  let promptCalls = 0;
  let releasedOutcome: string | undefined;
  session.subscribe = () => {
    controller.abort();
    return () => { session.unsubscribeCalls += 1; };
  };
  session.promptImplementation = async () => { promptCalls += 1; };
  const executor = createPiChatExecutorWithSessionProvider({
    acquireSession: () => ({
      session,
      release(outcome) { releasedOutcome = outcome; },
    }),
    buildPrompt: () => "Run",
  });

  const events = [];
  for await (const event of executor.execute({ abortSignal: controller.signal })) events.push(event);

  assert.deepEqual(events, [{ type: "finish", cancelled: true, reason: "client-abort" }]);
  assert.equal(promptCalls, 0);
  assert.equal(session.abortCalls, 1);
  assert.equal(releasedOutcome, "cancelled");
});

test("does not create a session for an already aborted request", async () => {
  const controller = new AbortController();
  controller.abort();
  let sessionCreations = 0;
  const executor = createPiChatExecutor({
    createSession: () => {
      sessionCreations += 1;
      return new FakeSession();
    },
    buildPrompt: () => "Run",
  });
  const events = [];
  for await (const event of executor.execute({ abortSignal: controller.signal })) events.push(event);

  assert.deepEqual(events, [{ type: "finish", cancelled: true, reason: "client-abort" }]);
  assert.equal(sessionCreations, 0);
});
