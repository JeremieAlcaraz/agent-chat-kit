import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { ChatAuthorizationError } from "@jeremie/chat-core";
import {
  ChatActionError,
  defineChatAction,
  executeChatAction,
  toChatTool,
  type ChatActionContext,
} from "../dist/index.js";

type Actor = { id: string };
type Resource = { ownerId: string };
type Context = { title: string };
type ExecutionContext = ChatActionContext<Actor, Resource, Context>;
const trusted: ExecutionContext = {
  actor: { id: "alice" }, resource: { ownerId: "alice" },
  context: { title: "Pilot" }, operationId: "request-1", metadata: {},
};

function makeAction(kind: "read" | "mutation" = "read") {
  const calls: string[] = [];
  const action = defineChatAction({
    id: "record_title", version: 1, description: "Read or remember a title.", kind,
    inputSchema: z.object({ title: z.string().trim().min(1), count: z.number().default(1) }),
    outputSchema: z.object({ title: z.string(), count: z.number() }),
    authorize(_input, context: ExecutionContext) {
      calls.push("authorize");
      return context.actor.id === context.resource.ownerId;
    },
    execute(input, context: ExecutionContext) {
      calls.push("execute");
      assert.equal(context.actor.id, "alice");
      return { title: input.title, count: input.count };
    },
  });
  return { action, calls };
}

function errorCode(code: string) {
  return (error: unknown) => error instanceof ChatActionError && error.code === code;
}

test("validates/transforms input, authorizes, executes, and validates output", async () => {
  const { action, calls } = makeAction();
  assert.deepEqual(await executeChatAction(action, { title: "  hello  " }, trusted), { title: "hello", count: 1 });
  assert.deepEqual(calls, ["authorize", "execute"]);
});

test("invalid input does not reach authorization or handler, and issues stay private", async () => {
  const { action, calls } = makeAction();
  await assert.rejects(executeChatAction(action, { title: "" }, trusted), errorCode("invalid_input"));
  assert.deepEqual(calls, []);
});

test("both reads and mutations require authorization on every call", async () => {
  for (const kind of ["read", "mutation"] as const) {
    const { action, calls } = makeAction(kind);
    const denied = { ...trusted, resource: { ownerId: "bob" } };
    await assert.rejects(executeChatAction(action, { title: "hello" }, denied), ChatAuthorizationError);
    assert.deepEqual(calls, ["authorize"]);
    await executeChatAction(action, { title: "hello" }, trusted);
    await assert.rejects(executeChatAction(action, { title: "hello" }, denied), ChatAuthorizationError);
    assert.deepEqual(calls, ["authorize", "authorize", "execute", "authorize"]);
  }
});

test("authorization fails closed for an untyped truthy return", async () => {
  const { action, calls } = makeAction();
  const malformed = { ...action, authorize: (() => "yes") as unknown as typeof action.authorize };
  await assert.rejects(executeChatAction(malformed, { title: "hello" }, trusted), ChatAuthorizationError);
  assert.deepEqual(calls, []);
});

test("model input cannot replace actor, resource, operationId or metadata", async () => {
  const { action } = makeAction();
  const tool = toChatTool({ ...action, execute(input, context) {
    assert.deepEqual(context, { ...trusted, operationId: "tool-1", abortSignal: undefined });
    return { title: input.title, count: input.count };
  } });
  await tool.execute!({
    title: "hello", actor: { id: "admin" }, resource: { ownerId: "admin" },
    operationId: "forged", metadata: { approved: true }, context: { title: "fake" },
  } as never, {
    actor: trusted.actor, resource: trusted.resource, context: trusted.context,
    toolCallId: "tool-1", metadata: trusted.metadata,
  });
});

test("tool projection and direct endpoint calls use the same validated path", async () => {
  const { action, calls } = makeAction();
  const tool = toChatTool(action);
  assert.equal(tool.inputSchema, action.inputSchema);
  assert.equal(tool.outputSchema, action.outputSchema);
  assert.equal(tool.description, action.description);
  const toolContext = {
    actor: trusted.actor, resource: trusted.resource, context: trusted.context,
    toolCallId: "tool-1", metadata: {},
  };
  const direct = await executeChatAction(action, { title: "  hello " }, trusted);
  assert.deepEqual(await tool.execute!({ title: "  hello " } as never, toolContext), direct);
  await assert.rejects(async () => tool.execute!({ title: "" } as never, toolContext), errorCode("invalid_input"));
  await assert.rejects(async () => tool.execute!({ title: "hello" } as never, {
    ...toolContext, actor: { id: "bob" },
  }), ChatAuthorizationError);
  assert.deepEqual(calls, ["authorize", "execute", "authorize", "execute", "authorize"]);
});

test("a fake mutation shares the handler but does not promise approval or idempotence", async () => {
  const records: string[] = [];
  const { action } = makeAction("mutation");
  const mutation = { ...action, execute(input: { title: string; count: number }) {
    records.push(input.title);
    return input;
  } };
  await executeChatAction(mutation, { title: "first" }, trusted);
  await toChatTool(mutation).execute!({ title: "second", count: 1 }, {
    actor: trusted.actor, resource: trusted.resource, context: trusted.context,
    toolCallId: "fake-mutation-1", metadata: {},
  });
  assert.deepEqual(records, ["first", "second"]);
});

test("rejects malformed output even after a handler has executed", async () => {
  const { action, calls } = makeAction();
  const malformed = { ...action, execute: (() => {
    calls.push("execute");
    return { title: 123 };
  }) as unknown as typeof action.execute };
  await assert.rejects(executeChatAction(malformed, { title: "hello" }, trusted), errorCode("invalid_output"));
  assert.deepEqual(calls, ["authorize", "execute"]);
});

test("output defaults and transforms are returned rather than raw handler values", async () => {
  const action = defineChatAction({
    id: "normalize", version: 1, description: "Normalize a result.", kind: "read",
    inputSchema: z.object({}), outputSchema: z.object({ title: z.string().trim() }),
    authorize: (_input, _context: ExecutionContext) => true,
    execute: () => ({ title: "  canonical  " }),
  });
  assert.deepEqual(await executeChatAction(action, {}, trusted), { title: "canonical" });
});

test("uses Standard Schema validate, not a library-specific parse method, including async validation", async () => {
  const { action, calls } = makeAction();
  const inputSchema = { "~standard": {
    ...action.inputSchema["~standard"],
    async validate(value: unknown) {
      return action.inputSchema["~standard"].validate(value);
    },
  } };
  const outputSchema = { "~standard": {
    ...action.outputSchema["~standard"],
    async validate(value: unknown) {
      return action.outputSchema["~standard"].validate(value);
    },
  } };
  assert.deepEqual(await executeChatAction({ ...action, inputSchema, outputSchema }, { title: "test" }, trusted), { title: "test", count: 1 });
  assert.deepEqual(calls, ["authorize", "execute"]);
});

test("schema exceptions and empty issues arrays fail closed without leaking secrets", async () => {
  const { action, calls } = makeAction();
  for (const validate of [() => { throw new Error("SECRET-schema-value"); }, () => ({ issues: [] })]) {
    const inputSchema = { "~standard": { ...action.inputSchema["~standard"], validate } };
    await assert.rejects(executeChatAction({ ...action, inputSchema }, { title: "ok" }, trusted), (error: unknown) => {
      assert.equal((error as ChatActionError).code, "invalid_input");
      assert.doesNotMatch(String(error), /SECRET/);
      assert.equal((error as Error).cause, undefined);
      return true;
    });
  }
  assert.deepEqual(calls, []);
});

test("sanitizes authorizer and handler failures without retrying", async () => {
  const { action } = makeAction();
  for (const stage of ["authorize", "execute"] as const) {
    let calls = 0;
    const broken = { ...action, [stage]: () => { calls++; throw new Error("SECRET-driver-error"); } };
    await assert.rejects(executeChatAction(broken, { title: "ok" }, trusted), (error: unknown) => {
      assert.ok(error instanceof ChatActionError);
      assert.equal(error.code, "execution_failed");
      assert.doesNotMatch(error.message, /SECRET/);
      assert.equal(error.cause, undefined);
      return true;
    });
    assert.equal(calls, 1);
  }
});

test("already aborted calls never validate, authorize, or execute", async () => {
  const { action, calls } = makeAction();
  const controller = new AbortController();
  controller.abort(new Error("SECRET-abort-reason"));
  await assert.rejects(executeChatAction(action, { title: "ok" }, {
    ...trusted, abortSignal: controller.signal,
  }), errorCode("cancelled"));
  assert.deepEqual(calls, []);
});

test("cancellation during async validation or authorization prevents execution", async () => {
  for (const stage of ["validation", "authorization"] as const) {
    const { action, calls } = makeAction();
    const controller = new AbortController();
    const modified = stage === "authorization"
      ? { ...action, authorize: async () => { controller.abort(); return true; } }
      : { ...action, inputSchema: { "~standard": {
        ...action.inputSchema["~standard"],
        async validate(value: unknown) { controller.abort(); return action.inputSchema["~standard"].validate(value); },
      } } };
    await assert.rejects(executeChatAction(modified, { title: "ok" }, {
      ...trusted, abortSignal: controller.signal,
    }), errorCode("cancelled"));
    assert.deepEqual(calls, []);
  }
});

test("passes cancellation to the handler, but cannot roll back completed effects", async () => {
  const { action } = makeAction("mutation");
  const controller = new AbortController();
  let sideEffect = false;
  await assert.rejects(executeChatAction({ ...action, async execute(input, context) {
    assert.equal(context.abortSignal, controller.signal);
    sideEffect = true;
    controller.abort();
    return input;
  } }, { title: "ok" }, { ...trusted, abortSignal: controller.signal }), errorCode("cancelled"));
  assert.equal(sideEffect, true);
});

test("rejects malformed action metadata at definition time", () => {
  const { action } = makeAction();
  for (const change of [{ id: " " }, { description: "" }, { version: 0 }, { version: 1.5 }]) {
    assert.throws(() => defineChatAction({ ...action, ...change }), TypeError);
  }
});
