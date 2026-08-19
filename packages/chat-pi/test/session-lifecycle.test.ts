import assert from "node:assert/strict";
import test from "node:test";
import type { ChatStreamEvent } from "@jeremie/chat-core";
import {
  createInMemoryPiSessionStore,
  createPiSessionChatExecutor,
  type PiChatSession,
  type PiRuntimeEvent,
} from "../dist/index.js";

type Request = {
  actorKey: string;
  channelKey: string;
  conversationKey: string;
  prompt: string;
  abortSignal?: AbortSignal;
};

class LifecycleSession implements PiChatSession {
  private listener: ((event: PiRuntimeEvent) => void) | undefined;
  readonly prompts: string[] = [];
  abortCalls = 0;
  disposeCalls = 0;
  promptImplementation: (text: string) => Promise<void> = async (text) => {
    this.emit({
      type: "message_update",
      assistantMessageEvent: { type: "text_delta", delta: `reply:${text}` },
    });
  };

  subscribe(listener: (event: PiRuntimeEvent) => void): () => void {
    this.listener = listener;
    return () => { this.listener = undefined; };
  }

  emit(event: PiRuntimeEvent): void {
    this.listener?.(event);
  }

  prompt(text: string): Promise<void> {
    this.prompts.push(text);
    return this.promptImplementation(text);
  }

  async abort(): Promise<void> {
    this.abortCalls += 1;
  }

  dispose(): void {
    this.disposeCalls += 1;
  }
}

function request(overrides: Partial<Request> = {}): Request {
  return {
    actorKey: "actor-1",
    channelKey: "web",
    conversationKey: "conversation-1",
    prompt: "Hello",
    ...overrides,
  };
}

function identityFromRequest(value: Request) {
  return {
    actorKey: value.actorKey,
    channelKey: value.channelKey,
    conversationKey: value.conversationKey,
  };
}

async function collect(
  stream: AsyncIterable<ChatStreamEvent>,
): Promise<ChatStreamEvent[]> {
  const result: ChatStreamEvent[] = [];
  for await (const event of stream) result.push(event);
  return result;
}

test("reuses a healthy session for sequential runs of the same conversation", async () => {
  const store = createInMemoryPiSessionStore({ ttlMs: 60_000 });
  const session = new LifecycleSession();
  let creations = 0;
  const executor = createPiSessionChatExecutor({
    sessionStore: store,
    resolveSessionIdentity: identityFromRequest,
    createSession: () => {
      creations += 1;
      return session;
    },
    buildPrompt: (value: Request) => value.prompt,
  });

  assert.deepEqual(await collect(executor.execute(request({ prompt: "One" }))), [
    { type: "text-delta", delta: "reply:One" },
    { type: "finish", cancelled: false },
  ]);
  assert.deepEqual(await collect(executor.execute(request({ prompt: "Two" }))), [
    { type: "text-delta", delta: "reply:Two" },
    { type: "finish", cancelled: false },
  ]);
  assert.equal(creations, 1);
  assert.deepEqual(session.prompts, ["One", "Two"]);
  assert.equal(session.disposeCalls, 0);
  await store.dispose();
  assert.equal(session.disposeCalls, 1);
});

test("isolates actors, channels, and conversations even when other keys match", async () => {
  const store = createInMemoryPiSessionStore({ ttlMs: 60_000 });
  const sessions: LifecycleSession[] = [];
  const executor = createPiSessionChatExecutor({
    sessionStore: store,
    resolveSessionIdentity: identityFromRequest,
    createSession: () => {
      const session = new LifecycleSession();
      sessions.push(session);
      return session;
    },
    buildPrompt: (value: Request) => value.prompt,
  });

  for (const value of [
    request(),
    request({ actorKey: "actor-2" }),
    request({ channelKey: "telegram" }),
    request({ conversationKey: "conversation-2" }),
    request(),
  ]) {
    await collect(executor.execute(value));
  }

  assert.equal(sessions.length, 4);
  assert.deepEqual(sessions.map((session) => session.prompts.length), [2, 1, 1, 1]);
  await store.dispose();
});

test("rejects a concurrent run with a stable sanitized busy event", async () => {
  const store = createInMemoryPiSessionStore({ ttlMs: 60_000 });
  const session = new LifecycleSession();
  let releasePrompt!: () => void;
  session.promptImplementation = () => new Promise<void>((resolve) => {
    releasePrompt = resolve;
    session.emit({
      type: "message_update",
      assistantMessageEvent: { type: "text_delta", delta: "running" },
    });
  });
  const executor = createPiSessionChatExecutor({
    sessionStore: store,
    resolveSessionIdentity: identityFromRequest,
    createSession: () => session,
    buildPrompt: (value: Request) => value.prompt,
  });
  const first = executor.execute(request())[Symbol.asyncIterator]();

  assert.deepEqual((await first.next()).value, { type: "text-delta", delta: "running" });
  assert.deepEqual(await collect(executor.execute(request({ prompt: "Overlap" }))), [{
    type: "error",
    code: "pi_session_busy",
    message: "A response is already running for this conversation.",
    retryable: true,
  }]);
  releasePrompt();
  assert.deepEqual((await first.next()).value, { type: "finish", cancelled: false });
  assert.equal((await first.next()).done, true);
  await store.dispose();
});

test("cancellation aborts and evicts a session before the next run", async () => {
  const store = createInMemoryPiSessionStore({ ttlMs: 60_000 });
  const firstSession = new LifecycleSession();
  const secondSession = new LifecycleSession();
  let releasePrompt!: () => void;
  firstSession.promptImplementation = () => new Promise<void>((resolve) => {
    releasePrompt = resolve;
    firstSession.emit({
      type: "message_update",
      assistantMessageEvent: { type: "text_delta", delta: "running" },
    });
  });
  firstSession.abort = async () => {
    firstSession.abortCalls += 1;
    releasePrompt();
  };
  let creations = 0;
  const executor = createPiSessionChatExecutor({
    sessionStore: store,
    resolveSessionIdentity: identityFromRequest,
    createSession: () => creations++ === 0 ? firstSession : secondSession,
    buildPrompt: (value: Request) => value.prompt,
  });
  const controller = new AbortController();
  const iterator = executor.execute(request({ abortSignal: controller.signal }))[Symbol.asyncIterator]();

  assert.deepEqual((await iterator.next()).value, { type: "text-delta", delta: "running" });
  controller.abort();
  assert.deepEqual((await iterator.next()).value, {
    type: "finish",
    cancelled: true,
    reason: "client-abort",
  });
  assert.equal((await iterator.next()).done, true);
  assert.equal(firstSession.abortCalls, 1);
  assert.equal(firstSession.disposeCalls, 1);

  await collect(executor.execute(request({ prompt: "Fresh" })));
  assert.equal(creations, 2);
  assert.deepEqual(secondSession.prompts, ["Fresh"]);
  await store.dispose();
});

test("failed prompts and failed creation do not poison the conversation", async () => {
  const store = createInMemoryPiSessionStore({ ttlMs: 60_000 });
  const failedPromptSession = new LifecycleSession();
  failedPromptSession.promptImplementation = async () => {
    throw new Error("provider secret");
  };
  const recovered = new LifecycleSession();
  let attempts = 0;
  const executor = createPiSessionChatExecutor({
    sessionStore: store,
    resolveSessionIdentity: identityFromRequest,
    createSession: () => {
      attempts += 1;
      if (attempts === 1) throw new Error("creation secret");
      if (attempts === 2) return failedPromptSession;
      return recovered;
    },
    buildPrompt: (value: Request) => value.prompt,
  });

  for (const expectedAttempt of [1, 2]) {
    const result = await collect(executor.execute(request()));
    assert.deepEqual(result, [{
      type: "error",
      code: "pi_execution_failed",
      message: "The assistant request failed.",
      retryable: false,
    }]);
    assert.doesNotMatch(JSON.stringify(result), /secret/);
    assert.equal(attempts, expectedAttempt);
  }
  assert.equal(failedPromptSession.disposeCalls, 1);

  const result = await collect(executor.execute(request({ prompt: "Recovered" })));
  assert.deepEqual(result.at(-1), { type: "finish", cancelled: false });
  assert.equal(attempts, 3);
  await store.dispose();
});

test("rejects client-shaped path targets before creating a session", async () => {
  const store = createInMemoryPiSessionStore({ ttlMs: 60_000 });
  let creations = 0;
  const executor = createPiSessionChatExecutor({
    sessionStore: store,
    resolveSessionIdentity: identityFromRequest,
    createSession: () => {
      creations += 1;
      return new LifecycleSession();
    },
    buildPrompt: (value: Request) => value.prompt,
  });

  const result = await collect(executor.execute(request({ conversationKey: "../../session.jsonl" })));
  assert.deepEqual(result, [{
    type: "error",
    code: "pi_execution_failed",
    message: "The assistant request failed.",
    retryable: false,
  }]);
  assert.equal(creations, 0);
  assert.doesNotMatch(JSON.stringify(result), /session\.jsonl/);
  await store.dispose();
});
