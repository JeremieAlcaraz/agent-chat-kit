import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { ChatAuthorizationError } from "@jeremie/chat-core";
import { ChatApprovalError, createChatApprovalController, createMemoryChatProposalStore, defineChatAction, type ChatActionContext, type ChatProposalStore } from "../dist/index.js";

type Context = ChatActionContext<{ id: string }, { owner: string }, { conversation: string; channel: "human" | "model" }>;
const model: Context = { actor: { id: "alice" }, resource: { owner: "alice" }, context: { conversation: "one", channel: "model" }, operationId: "request", metadata: {} };
const human: Context = { ...model, context: { ...model.context, channel: "human" } };
const code = (expected: string) => (error: unknown) => error instanceof ChatApprovalError && error.code === expected;
function fixture(options: { failAfterEffect?: boolean; store?: ChatProposalStore } = {}) {
  let value = "initial"; let revision = 1; let effects = 0; let now = 0;
  const ids: string[] = [];
  const store = options.store ?? createMemoryChatProposalStore();
  const action = defineChatAction({ id: "setValue", version: 1, description: "Set a fictional value.", kind: "mutation",
    inputSchema: z.object({ name: z.string().trim().min(1) }), outputSchema: z.object({ value: z.string() }),
    authorize: (_input, context: Context) => context.actor.id === context.resource.owner,
    execute(input, context: Context) {
      assert.equal(context.metadata.expectedRevision, String(revision));
      effects++; ids.push(context.operationId); value = input.name; revision++;
      if (options.failAfterEffect) throw new Error("private effect/driver information");
      return { value };
    },
  });
  const settings = { action, store, clock: () => now, ttlMs: 50,
    scope: (context: Context) => ({ actorId: context.actor.id, resourceId: context.resource.owner, conversationId: context.context.conversation }),
    authorizeHuman: (context: Context) => context.context.channel === "human",
    review: (input: { name: string }) => ({ revision: String(revision), before: value, after: input.name }),
  };
  return { action, store, settings, controller: createChatApprovalController(settings), effects: () => effects, value: () => value, ids,
    advance: () => { now = 50; }, externalWrite: () => { value = "external"; revision++; } };
}

test("proposing validates/normalizes but never executes; forged fields grant no human capability", async () => {
  const f = fixture();
  const p = await f.controller.propose({ name: "  next  ", approval: true, actor: "root", operationId: "forged" }, model);
  assert.deepEqual(p.input, { name: "next" }); assert.equal(p.status, "proposed"); assert.equal(f.effects(), 0);
  await assert.rejects(f.controller.confirm(p.id, 1, { ...model, metadata: { approval: true, human: true } }), code("forbidden"));
  assert.equal(f.effects(), 0);
  const applied = await f.controller.confirm(p.id, 1, human);
  assert.equal(applied.status, "applied"); assert.deepEqual(applied.output, { value: "next" }); assert.deepEqual(f.ids, [p.id]);
});

test("wrong actor/resource/conversation cannot confirm an owned proposal", async () => {
  const f = fixture(); const p = await f.controller.propose({ name: "next" }, model);
  for (const context of [
    { ...human, actor: { id: "bob" }, resource: { owner: "bob" } },
    { ...human, resource: { owner: "other" } },
    { ...human, context: { ...human.context, conversation: "other" } },
  ]) await assert.rejects(f.controller.confirm(p.id, 1, context), code("forbidden"));
  assert.equal(f.effects(), 0);
});

test("editing changes the version and invalidates old consent without mutating", async () => {
  const f = fixture(); const p = await f.controller.propose({ name: "old" }, model);
  const edited = await f.controller.edit(p.id, 1, { name: "edited" }, human);
  assert.equal(edited.version, 2); assert.equal(f.effects(), 0);
  await assert.rejects(f.controller.confirm(p.id, 1, human), code("conflict"));
  await assert.rejects(f.controller.edit(p.id, 2, { name: " " }, human));
  assert.equal((await f.store.get(p.id))?.version, 2);
  await f.controller.confirm(p.id, 2, human); assert.equal(f.value(), "edited");
});

test("rejection and expiration prevent execution; rejection retries are harmless", async () => {
  const f = fixture(); const p = await f.controller.propose({ name: "rejected" }, model);
  assert.equal((await f.controller.reject(p.id, 1, human)).status, "rejected");
  assert.equal((await f.controller.reject(p.id, 1, human)).status, "rejected");
  await assert.rejects(f.controller.confirm(p.id, 1, human), code("conflict"));
  const expiry = await f.controller.propose({ name: "expired" }, model); f.advance();
  await assert.rejects(f.controller.confirm(expiry.id, 1, human), code("expired"));
  assert.equal((await f.store.get(expiry.id))?.status, "expired"); assert.equal(f.effects(), 0);
});

test("changed revision, action version or authorization prevents execution", async () => {
  const f = fixture(); const p = await f.controller.propose({ name: "next" }, model); f.externalWrite();
  await assert.rejects(f.controller.confirm(p.id, 1, human), code("stale"));
  const version = await f.controller.propose({ name: "versioned" }, model);
  const changed = createChatApprovalController({ ...f.settings, action: { ...f.action, version: 2 } });
  await assert.rejects(changed.confirm(version.id, 1, human), code("stale"));
  const authorized = await f.controller.propose({ name: "authorized" }, model);
  const denied = createChatApprovalController({ ...f.settings, action: { ...f.action, authorize: () => false } });
  await assert.rejects(denied.confirm(authorized.id, 1, human), ChatAuthorizationError);
  assert.equal(f.effects(), 0);
});

test("concurrent confirmations and retries execute one effect and return cached output", async () => {
  const f = fixture(); const p = await f.controller.propose({ name: "once" }, model);
  const results = await Promise.all(Array.from({ length: 8 }, () => f.controller.confirm(p.id, 1, human)));
  assert.ok(results.every(r => ["applying", "applied"].includes(r.status)));
  assert.equal(f.effects(), 1);
  assert.deepEqual((await f.controller.confirm(p.id, 1, human)).output, { value: "once" });
  assert.equal(f.effects(), 1);
});

test("write then throw is uncertain and never automatically replayed", async () => {
  const f = fixture({ failAfterEffect: true }); const p = await f.controller.propose({ name: "effect happened" }, model);
  assert.equal((await f.controller.confirm(p.id, 1, human)).status, "uncertain");
  assert.equal(f.value(), "effect happened");
  assert.equal((await f.controller.confirm(p.id, 1, human)).status, "uncertain"); assert.equal(f.effects(), 1);
  assert.doesNotMatch(JSON.stringify(await f.store.get(p.id)), /private effect/);
});

test("result-store failure leaves applying non-replayable, also for a recreated controller using the SAME store", async () => {
  const base = createMemoryChatProposalStore();
  const broken: ChatProposalStore = { ...base, compareAndSwap(id, expected, next) {
    if (expected.status === "applying") throw new Error("private storage outage");
    return base.compareAndSwap(id, expected, next);
  } };
  const f = fixture({ store: broken }); const p = await f.controller.propose({ name: "persisted effect" }, model);
  await assert.rejects(f.controller.confirm(p.id, 1, human), code("uncertain"));
  assert.equal((await base.get(p.id))?.status, "applying");
  const recreated = createChatApprovalController({ ...f.settings, store: base });
  assert.equal((await recreated.confirm(p.id, 1, human)).status, "applying"); assert.equal(f.effects(), 1);
  // This is not a durable process-crash test: memory is deliberately retained here.
});

test("store/returned-record mutation cannot alter owned inputs and stale CAS fails", async () => {
  const f = fixture(); const p = await f.controller.propose({ name: "original" }, model);
  (p.input as { name: string }).name = "tampered"; p.scope.actorId = "root";
  const fetched = (await f.store.get(p.id))!; (fetched.input as { name: string }).name = "tampered again";
  assert.equal(await f.store.compareAndSwap(p.id, { version: 999, status: "proposed" }, fetched), false);
  await f.controller.confirm(p.id, 1, human); assert.equal(f.value(), "original");
});

test("unstable normalization is rejected at confirmation rather than approving different arguments", async () => {
  const f = fixture(); let sequence = 0;
  const action = { ...f.action, inputSchema: z.object({ name: z.string() }).transform(() => ({ name: String(++sequence) })) };
  const controller = createChatApprovalController({ ...f.settings, action });
  const p = await controller.propose({ name: "next" }, model);
  await assert.rejects(controller.confirm(p.id, 1, human), code("stale")); assert.equal(f.effects(), 0);
});

test("private store errors are sanitized and a truthy nonboolean CAS cannot authorize an effect", async () => {
  const base = createMemoryChatProposalStore();
  const f = fixture({ store: { ...base, create() { throw new Error("secret driver password"); } } });
  await assert.rejects(f.controller.propose({ name: "x" }, model), error => error instanceof ChatApprovalError && error.code === "unavailable" && !JSON.stringify(error).includes("secret"));
  const wrong = fixture({ store: { ...base, compareAndSwap: (() => "yes") as unknown as ChatProposalStore["compareAndSwap"] } });
  const p = await wrong.controller.propose({ name: "x" }, model);
  await assert.rejects(wrong.controller.confirm(p.id, 1, human), code("conflict")); assert.equal(wrong.effects(), 0);
});

test("post-effect invalid output and cooperative cancellation remain uncertain, not replayable failures", async () => {
  for (const kind of ["output", "cancel"] as const) {
    const f = fixture(); const abort = new AbortController();
    const action = { ...f.action, execute(input: { name: string }, context: Context) {
      const output = f.action.execute(input, context);
      if (kind === "cancel") abort.abort("private reason");
      return kind === "output" ? { value: 123 } as unknown as { value: string } : output;
    } };
    const controller = createChatApprovalController({ ...f.settings, action });
    const p = await controller.propose({ name: "written" }, model);
    assert.equal((await controller.confirm(p.id, 1, { ...human, abortSignal: abort.signal })).status, "uncertain");
    await controller.confirm(p.id, 1, human); assert.equal(f.effects(), 1);
  }
});

test("human authorization fails closed for truthy nonboolean return", async () => {
  const f = fixture(); const p = await f.controller.propose({ name: "next" }, model);
  const controller = createChatApprovalController({ ...f.settings, authorizeHuman: (() => "yes") as unknown as typeof f.settings.authorizeHuman });
  await assert.rejects(controller.confirm(p.id, 1, human), code("forbidden")); assert.equal(f.effects(), 0);
});
