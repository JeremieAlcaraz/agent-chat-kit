import assert from "node:assert/strict";
import test from "node:test";
import {
  PiSessionBusyError,
  PiSessionStoreDisposedError,
  createInMemoryPiSessionStore,
  definePiSessionIdentity,
  type PiChatSession,
  type PiRuntimeEvent,
  type PiSessionIdentity,
} from "../dist/index.js";

class StoredSession implements PiChatSession {
  abortCalls = 0;
  disposeCalls = 0;

  subscribe(_listener: (event: PiRuntimeEvent) => void): () => void {
    return () => {};
  }

  async prompt(_text: string): Promise<void> {}

  async abort(): Promise<void> {
    this.abortCalls += 1;
  }

  dispose(): void {
    this.disposeCalls += 1;
  }
}

const identity: PiSessionIdentity = {
  actorKey: "actor-1",
  channelKey: "web",
  conversationKey: "conversation-1",
};

test("validates structured server-owned identities without path separators", () => {
  assert.deepEqual(definePiSessionIdentity(identity), identity);
  for (const invalid of [
    { ...identity, actorKey: "" },
    { ...identity, channelKey: "../telegram" },
    { ...identity, conversationKey: "folder/chat" },
    { ...identity, conversationKey: "with space" },
    { ...identity, conversationKey: "x".repeat(129) },
  ]) {
    assert.throws(() => definePiSessionIdentity(invalid), /bounded server-owned identifier/);
  }
});

test("reuses completed sessions and rejects overlapping acquisition atomically", async () => {
  const store = createInMemoryPiSessionStore({ ttlMs: 1_000 });
  const session = new StoredSession();
  let creations = 0;
  const createSession = () => {
    creations += 1;
    return session;
  };

  const first = await store.acquire({ identity, createSession });
  await assert.rejects(
    Promise.resolve(store.acquire({ identity, createSession })),
    PiSessionBusyError,
  );
  await first.release("completed");

  const second = await store.acquire({ identity, createSession });
  assert.equal(second.session, session);
  assert.equal(creations, 1);
  await second.release("completed");
  await store.dispose();
  assert.equal(session.disposeCalls, 1);
});

test("expires only idle sessions and refreshes them with a new factory result", async () => {
  let now = 1_000;
  const store = createInMemoryPiSessionStore({ ttlMs: 100, now: () => now });
  const firstSession = new StoredSession();
  const secondSession = new StoredSession();
  const sessions = [firstSession, secondSession];
  let creations = 0;

  const first = await store.acquire({
    identity,
    createSession: () => sessions[creations++]!,
  });
  now = 2_000;
  assert.equal(await store.sweepExpired(), 0, "active sessions must not expire");
  await first.release("completed");
  now = 2_099;
  assert.equal(await store.sweepExpired(), 0);
  now = 2_100;
  assert.equal(await store.sweepExpired(), 1);
  assert.equal(firstSession.disposeCalls, 1);

  const second = await store.acquire({
    identity,
    createSession: () => sessions[creations++]!,
  });
  assert.equal(second.session, secondSession);
  assert.equal(creations, 2);
  await second.release("completed");
  await store.dispose();
});

test("reserves an expired identity before asynchronous recreation", async () => {
  let now = 0;
  const store = createInMemoryPiSessionStore({ ttlMs: 10, now: () => now });
  const oldSession = new StoredSession();
  const oldLease = await store.acquire({ identity, createSession: () => oldSession });
  await oldLease.release("completed");
  now = 10;

  let resolveCreation!: (session: StoredSession) => void;
  const replacement = new StoredSession();
  const firstAcquire = store.acquire({
    identity,
    createSession: () => new Promise<StoredSession>((resolve) => {
      resolveCreation = resolve;
    }),
  });
  await assert.rejects(
    Promise.resolve(store.acquire({ identity, createSession: () => new StoredSession() })),
    PiSessionBusyError,
  );
  resolveCreation(replacement);
  const lease = await firstAcquire;
  assert.equal(lease.session, replacement);
  assert.equal(oldSession.disposeCalls, 1);
  await lease.release("completed");
  await store.dispose();
});

test("invalidates cancelled and failed leases instead of reusing uncertain state", async () => {
  for (const outcome of ["cancelled", "failed"] as const) {
    const store = createInMemoryPiSessionStore({ ttlMs: 1_000 });
    const firstSession = new StoredSession();
    const secondSession = new StoredSession();
    let creations = 0;
    const first = await store.acquire({
      identity,
      createSession: () => creations++ === 0 ? firstSession : secondSession,
    });
    await first.release(outcome);
    assert.equal(firstSession.disposeCalls, 1);

    const second = await store.acquire({
      identity,
      createSession: () => creations++ === 0 ? firstSession : secondSession,
    });
    assert.equal(second.session, secondSession);
    await second.release("completed");
    await store.dispose();
  }
});

test("aborts active sessions on explicit deletion and global disposal", async () => {
  const store = createInMemoryPiSessionStore({ ttlMs: 1_000 });
  const deleted = new StoredSession();
  const activeAtShutdown = new StoredSession();
  const first = await store.acquire({ identity, createSession: () => deleted });
  assert.equal(await store.delete(identity), true);
  assert.equal(deleted.abortCalls, 1);
  assert.equal(deleted.disposeCalls, 1);
  await first.release("completed");
  assert.equal(deleted.disposeCalls, 1);

  await store.acquire({
    identity: { ...identity, conversationKey: "conversation-2" },
    createSession: () => activeAtShutdown,
  });
  await store.dispose();
  assert.equal(activeAtShutdown.abortCalls, 1);
  assert.equal(activeAtShutdown.disposeCalls, 1);
  await assert.rejects(
    Promise.resolve(store.acquire({ identity, createSession: () => new StoredSession() })),
    PiSessionStoreDisposedError,
  );
});

test("failed creation leaves no lock and disposal cleans a concurrent creation once", async () => {
  const store = createInMemoryPiSessionStore({ ttlMs: 1_000 });
  await assert.rejects(
    Promise.resolve(store.acquire({
      identity,
      createSession: () => { throw new Error("creation failed"); },
    })),
    /creation failed/,
  );
  const recovered = new StoredSession();
  const lease = await store.acquire({ identity, createSession: () => recovered });
  await lease.release("completed");
  await store.delete(identity);

  let resolveCreation!: (session: StoredSession) => void;
  const pendingSession = new StoredSession();
  const pending = store.acquire({
    identity,
    createSession: () => new Promise<StoredSession>((resolve) => {
      resolveCreation = resolve;
    }),
  });
  await Promise.resolve();
  const disposal = Promise.resolve(store.dispose());
  resolveCreation(pendingSession);
  await assert.rejects(Promise.resolve(pending), PiSessionStoreDisposedError);
  await disposal;
  assert.equal(pendingSession.disposeCalls, 1);
});

test("contains cleanup failures on the operator-only diagnostic path", async () => {
  const observed: unknown[] = [];
  const store = createInMemoryPiSessionStore({
    ttlMs: 1_000,
    onError: (error) => observed.push(error),
  });
  const session = new StoredSession();
  session.abort = async () => { throw new Error("abort diagnostic"); };
  session.dispose = () => { throw new Error("dispose diagnostic"); };
  await store.acquire({ identity, createSession: () => session });

  await store.dispose();
  assert.equal(observed.length, 2);
  assert.match(String(observed[0]), /abort diagnostic/);
  assert.match(String(observed[1]), /dispose diagnostic/);
});
