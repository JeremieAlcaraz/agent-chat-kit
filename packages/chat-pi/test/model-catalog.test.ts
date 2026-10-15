import assert from "node:assert/strict";
import test from "node:test";
import { createCloverModelCatalog, CloverModelError } from "../dist/index.js";

const key = "synthetic-private-canary-42";
const response = (ids: string[]) => Response.json({ object: "list", data: ids.map(id => ({ id, object: "model", owned_by: key, headers: { Authorization: key }, reasoning: true })) });
function catalog(fetcher: typeof fetch, more = {}) {
  return createCloverModelCatalog({ baseUrl: "https://clover.example/v1", getApiKey: () => key, fetch: fetcher, ...more });
}
const code = (expected: string) => (error: unknown) => error instanceof CloverModelError && error.code === expected && !JSON.stringify(error).includes(key) && !error.stack?.includes(key);

test("GET projection is immutable, sorted, deduplicated and contains no provider/private fields", async () => {
  const c = catalog(async (url, init) => {
    assert.equal(url, "https://clover.example/v1/models");
    assert.equal(init?.method, "GET"); assert.equal(init?.redirect, "error");
    assert.equal(new Headers(init?.headers).get("Authorization"), `Bearer ${key}`);
    return response(["beta", "alpha", "alpha"]);
  });
  const snapshot = await c.list();
  assert.deepEqual(snapshot.models, [{ id: "alpha" }, { id: "beta" }]);
  assert(!JSON.stringify(snapshot).includes(key));
  assert(Object.isFrozen(snapshot) && Object.isFrozen(snapshot.models) && Object.isFrozen(snapshot.models[0]));
});

test("cache hits, expiry and explicit refresh track additions/removals without a static list", async () => {
  let now = 100, calls = 0, ids = ["first"];
  const c = catalog(async () => { calls++; return response(ids); }, { now: () => now, ttlMs: 50 });
  const first = await c.list(); assert.strictEqual(await c.list(), first); assert.equal(calls, 1);
  ids = ["second"]; now = 150; assert.deepEqual((await c.list()).models, [{ id: "second" }]);
  ids = []; assert.deepEqual((await c.list({ refresh: true })).models, []); assert.equal(calls, 3);
});

for (const status of [401, 403, 429, 500]) {
  test(`HTTP ${status} is sanitized and invalidates cached availability`, async () => {
    let failing = false;
    const c = catalog(async () => failing ? new Response(key, { status }) : response(["alpha"]));
    await c.list(); failing = true;
    await assert.rejects(c.list({ refresh: true }), code(status < 404 ? "catalog_auth_refused" : "catalog_unavailable"));
    await assert.rejects(c.list(), code(status < 404 ? "catalog_auth_refused" : "catalog_unavailable"));
  });
}

for (const payload of ["not-json", JSON.stringify({ data: "bad" }), JSON.stringify({ data: [{ id: "bad\nname" }] }), JSON.stringify({ data: [{ id: key }] }), JSON.stringify({ data: [], has_more: true })]) {
  test("malformed/truncated catalogs and secret-bearing IDs refuse without returning raw content", async () => {
    await assert.rejects(catalog(async () => new Response(payload)).list(), code("catalog_invalid"));
  });
}

test("response and model count bounds refuse instead of silently truncating", async () => {
  await assert.rejects(catalog(async () => response(["alpha", "beta"]), { maxModels: 1 }).list(), code("catalog_invalid"));
  await assert.rejects(catalog(async () => response(["alpha"]), { maxResponseBytes: 2 }).list(), code("catalog_limit"));
});

test("missing/invalid keys and thrown credential/transport errors stay opaque", async () => {
  for (const getApiKey of [() => "", () => "bad\nkey", () => { throw new Error(key); }]) {
    await assert.rejects(catalog(async () => response([]), { getApiKey }).list(), error => error instanceof CloverModelError && !String(error).includes(key));
  }
  await assert.rejects(catalog(async () => { throw new Error(key); }).list(), code("catalog_unavailable"));
});

test("timeout bounds stalled credentials and fetch even when injection ignores cancellation", async () => {
  await assert.rejects(catalog(() => new Promise(() => {}), { timeoutMs: 10 }).list(), code("catalog_timeout"));
  await assert.rejects(catalog(async () => response([]), { getApiKey: () => new Promise(() => {}), timeoutMs: 10 }).list(), code("catalog_timeout"));
});

test("pre-cancel and cancellation of stalled load refuse", async () => {
  const controller = new AbortController(); controller.abort();
  let calls = 0; const c = catalog(async () => { calls++; return response([]); });
  await assert.rejects(c.list({ signal: controller.signal }), code("catalog_cancelled")); assert.equal(calls, 0);
  const next = new AbortController(); const load = catalog(() => new Promise(() => {})).list({ signal: next.signal });
  next.abort(); await assert.rejects(load, code("catalog_cancelled"));
});

test("a late obsolete refresh cannot repopulate the cache", async () => {
  let resolve!: (r: Response) => void, calls = 0;
  const c = catalog(async () => ++calls === 1 ? new Promise<Response>(r => { resolve = r; }) : response(["new"]));
  const old = c.list(); await new Promise(r => setImmediate(r));
  const newer = await c.list({ refresh: true }); resolve(response(["old"]));
  await assert.rejects(old, code("catalog_superseded")); assert.strictEqual(await c.list(), newer);
});

test("SDK model errors keep explicit technical codes but never arbitrary causes/codes", () => {
  assert.equal(CloverModelError.toChatError(new CloverModelError("model_not_available")).code, "model_not_available");
  for (const error of [new Error(key), new CloverModelError(key)]) {
    const projected = CloverModelError.toChatError(error);
    assert.equal(projected.code, "pi_execution_failed"); assert.equal(projected.retryable, false);
    assert(!JSON.stringify(projected).includes(key));
  }
});

test("ordinary cold and expired reads share one load and immutable snapshot", async () => {
  let calls = 0, keys = 0, now = 100;
  const c = catalog(async () => { calls++; return response(["alpha"]); }, { now: () => now, ttlMs: 50, getApiKey: () => { keys++; return key; } });
  for (const time of [100, 150]) {
    now = time;
    const snapshots = await Promise.all(Array.from({ length: 16 }, () => c.list()));
    assert(snapshots.every(snapshot => snapshot === snapshots[0]));
  }
  assert.equal(calls, 2); assert.equal(keys, 2);
});

test("one cancelled waiter does not cancel another or discard its successful cache", async () => {
  let resolve!: (r: Response) => void, signal: AbortSignal | undefined, calls = 0;
  const c = catalog(async (_url, init) => { calls++; signal = init?.signal ?? undefined; return new Promise<Response>(r => { resolve = r; }); });
  const controller = new AbortController();
  const cancelled = assert.rejects(c.list({ signal: controller.signal }), code("catalog_cancelled"));
  const remaining = c.list(); await new Promise(r => setImmediate(r));
  controller.abort(); await cancelled; assert.equal(signal?.aborted, false);
  resolve(response(["alpha"])); const snapshot = await remaining;
  assert.strictEqual(await c.list(), snapshot); assert.equal(calls, 1);
});

test("all cancelled waiters abort transport; a new load cannot reuse late cancelled data", async () => {
  const queued: { resolve: (r: Response) => void; signal: AbortSignal | undefined }[] = [];
  const c = catalog(async (_url, init) => new Promise<Response>(resolve => queued.push({ resolve, signal: init?.signal ?? undefined })));
  const a = new AbortController(), b = new AbortController();
  const cancelled = Promise.all([a, b].map(controller => assert.rejects(c.list({ signal: controller.signal }), code("catalog_cancelled"))));
  await new Promise(r => setImmediate(r)); assert.equal(queued.length, 1);
  a.abort(); assert.equal(queued[0]!.signal?.aborted, false);
  b.abort(); await cancelled; assert.equal(queued[0]!.signal?.aborted, true);
  const fresh = c.list(); await new Promise(r => setImmediate(r)); assert.equal(queued.length, 2);
  queued[1]!.resolve(response(["new"])); const snapshot = await fresh;
  queued[0]!.resolve(response(["old"])); await new Promise(r => setImmediate(r));
  assert.strictEqual(await c.list(), snapshot); assert.deepEqual(snapshot.models, [{ id: "new" }]);
});

test("shared failures and deadlines reject all waiters; subsequent reads retry a fresh load", async () => {
  for (const mode of ["failure", "timeout"]) {
    let failing = true, calls = 0;
    const c = catalog(async () => { calls++; return failing ? mode === "failure" ? new Response("opaque", { status: 500 }) : new Promise<Response>(() => {}) : response(["alpha"]); }, { timeoutMs: 10 });
    await Promise.all(Array.from({ length: 4 }, () => assert.rejects(c.list(), code(mode === "failure" ? "catalog_unavailable" : "catalog_timeout"))));
    assert.equal(calls, 1); failing = false;
    assert.deepEqual((await c.list()).models, [{ id: "alpha" }]); assert.equal(calls, 2);
  }
});

test("an explicit refresh supersedes shared older reads; ordinary reads join the new generation", async () => {
  const queued: ((r: Response) => void)[] = [];
  const c = catalog(async () => new Promise<Response>(resolve => queued.push(resolve)));
  const obsolete = Promise.all([c.list(), c.list()].map(p => assert.rejects(p, code("catalog_superseded"))));
  await new Promise(r => setImmediate(r));
  const newer = c.list({ refresh: true }), joined = c.list(); await new Promise(r => setImmediate(r));
  assert.equal(queued.length, 2);
  queued[1]!(response(["new"])); const snapshot = await newer; assert.strictEqual(await joined, snapshot);
  queued[0]!(response(["old"])); await obsolete; assert.strictEqual(await c.list(), snapshot);
});

test("configuration refuses foreign insecure origins, credentials, paths and unbounded settings", () => {
  for (const baseUrl of ["http://foreign.example/v1", "https://user:key@clover.example/v1", "https://clover.example/other", "https://clover.example/v1?key=secret", "https://clover.example/v1#fragment"]) {
    assert.throws(() => catalog(async () => response([]), { baseUrl }), code("invalid_catalog_configuration"));
  }
  for (const more of [{ ttlMs: Infinity }, { maxModels: 0 }, { timeoutMs: 0 }, { maxResponseBytes: 9_000_000 }]) {
    assert.throws(() => catalog(async () => response([]), more), code("invalid_catalog_configuration"));
  }
});
