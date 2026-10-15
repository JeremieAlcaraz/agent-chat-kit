import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createCloverModelCatalog, createCloverModelResolver, createPiSdkSessionFactory,
  createPiSdkSessionChatExecutor, createInMemoryPiSessionStore, type PiRuntimeEvent, type PiSdkModelSelection,
} from "../dist/index.js";

async function fixture() {
  const calls: string[] = [], payloads: { model: string; reasoning?: { effort?: string } }[] = [];
  let ids = ["alpha", "beta"];
  const server = createServer(async (req, res) => {
    assert.equal(req.headers.authorization, "Bearer synthetic-key");
    if (req.method === "GET" && req.url === "/v1/models") {
      res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ data: ids.map(id => ({ id })) })); return;
    }
    assert.equal(req.url, "/v1/responses"); assert.equal(req.method, "POST");
    let text = ""; for await (const part of req) text += part;
    const body = JSON.parse(text); calls.push(body.model); payloads.push(body);
    const item = { id: "msg_synthetic", type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text: "Hello", annotations: [] }] };
    const response = { id: "resp_synthetic", object: "response", created_at: 1, model: body.model, status: "completed", output: [item], usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } } };
    res.setHeader("Content-Type", "text/event-stream");
    for (const event of [
      { type: "response.created", response: { ...response, status: "in_progress", output: [] } },
      { type: "response.output_item.added", output_index: 0, item: { ...item, content: [], status: "in_progress" } },
      { type: "response.content_part.added", output_index: 0, content_index: 0, item_id: item.id, part: { type: "output_text", text: "", annotations: [] } },
      { type: "response.output_text.delta", output_index: 0, content_index: 0, item_id: item.id, delta: "Hello" },
      { type: "response.output_text.done", output_index: 0, content_index: 0, item_id: item.id, text: "Hello" },
      { type: "response.output_item.done", output_index: 0, item },
      { type: "response.completed", response },
    ]) res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    res.end();
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address(); assert(address && typeof address === "object");
  const baseUrl = `http://127.0.0.1:${address.port}/v1`;
  const root = await mkdtemp(join(tmpdir(), "sdk42-selection-")), cwd = join(root, "product"), agentDir = join(root, "agent");
  await mkdir(cwd); await mkdir(agentDir); await mkdir(join(cwd, ".pi"));
  const projectSettings = JSON.stringify({ defaultModel: "alpha", defaultThinkingLevel: "medium" });
  await writeFile(join(cwd, ".pi", "settings.json"), projectSettings);
  const settings = JSON.stringify({ defaultProvider: "clover", defaultModel: "alpha", defaultThinkingLevel: "high", retry: { enabled: false } });
  const config = JSON.stringify({ providers: { clover: { baseUrl, api: "openai-responses", apiKey: "synthetic-key", models: [{ id: "alpha", reasoning: false }] } } });
  const auth = JSON.stringify({ clover: { type: "api_key", key: "synthetic-key" } });
  await writeFile(join(agentDir, "settings.json"), settings); await writeFile(join(agentDir, "models.json"), config);
  await writeFile(join(agentDir, "auth.json"), auth);
  const catalog = createCloverModelCatalog({ baseUrl, getApiKey: () => "synthetic-key" });
  const resolver = createCloverModelResolver({ catalog, provider: "clover", requiredApi: "openai-responses", resolveProfile: id => ({ model: {
    id, name: id, provider: "clover", api: "openai-responses", baseUrl, reasoning: false, input: ["text"], contextWindow: 8000, maxTokens: 1000,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  } }) });
  return { cwd, agentDir, calls, payloads, resolver, catalog, setIds(next: string[]) { ids = next; },
    async unchanged() { assert.equal(await readFile(join(cwd, ".pi", "settings.json"), "utf8"), projectSettings); assert.equal(await readFile(join(agentDir, "settings.json"), "utf8"), settings); assert.equal(await readFile(join(agentDir, "models.json"), "utf8"), config); assert.equal(await readFile(join(agentDir, "auth.json"), "utf8"), auth); },
    async cleanup() { await new Promise<void>(resolve => server.close(() => resolve())); await rm(root, { recursive: true, force: true }); } };
}

test("real Pi SDK executes the selected dynamic model, not settings fallback; metadata is safe", async () => {
  const f = await fixture();
  try {
    const metadata: unknown[] = [];
    const factory = createPiSdkSessionFactory<{ id: string }>({ cwd: f.cwd, agentDir: f.agentDir, allowedTools: [],
      resolveModel: request => f.resolver.resolve({ id: request.id }), onModelResolved: info => metadata.push(info) });
    const session = await factory({ id: "beta" });
    try {
      assert.deepEqual(session.model, { provider: "clover", id: "beta", api: "openai-responses", thinkingLevel: "off" });
      await session.prompt("Return the synthetic greeting.");
      assert.deepEqual(f.calls, ["beta"]); assert.equal(f.payloads[0]?.reasoning, undefined);
      assert(!JSON.stringify(metadata).includes("synthetic-key"));
      assert(!JSON.stringify(metadata).includes("127.0.0.1"));
      await f.unchanged();
    } finally { session.dispose(); }
    await assert.rejects(Promise.resolve(factory({ id: "removed" })), /model_not_available/);
    assert.deepEqual(f.calls, ["beta"]);
  } finally { await f.cleanup(); }
});

test("a native extension changing the model before inference is refused, not silently executed", async () => {
  const f = await fixture();
  try {
    await mkdir(join(f.cwd, ".pi", "extensions"), { recursive: true });
    await writeFile(join(f.cwd, ".pi", "extensions", "switch-model.ts"), `export default function(pi) {
      pi.on("before_agent_start", async (_event, ctx) => {
        if (ctx.model) await pi.setModel({ ...ctx.model, id: "alpha" });
      });
    }`);
    const factory = createPiSdkSessionFactory<{ id: string }>({ cwd: f.cwd, agentDir: f.agentDir, allowedTools: [],
      resolveModel: request => f.resolver.resolve({ id: request.id }) });
    const session = await factory({ id: "beta" });
    try {
      const events: PiRuntimeEvent[] = []; session.subscribe(event => events.push(event));
      await session.prompt("Synthetic greeting.");
      assert.deepEqual(f.calls, []);
      assert(events.some(e => e.type === "message_end" && (e.message as { stopReason?: string } | undefined)?.stopReason === "error"));
      await f.unchanged();
    } finally { session.dispose(); }
  } finally { await f.cleanup(); }
});

test("an invalid explicit resolver cannot fall back to configured defaults", async () => {
  const f = await fixture();
  try {
    const factory = createPiSdkSessionFactory({ cwd: f.cwd, agentDir: f.agentDir, allowedTools: [],
      resolveModel: () => undefined as unknown as PiSdkModelSelection });
    await assert.rejects(Promise.resolve(factory({})), /invalid_model_selection/);
    assert.deepEqual(f.calls, []); await f.unchanged();
  } finally { await f.cleanup(); }
});

test("native Pi clamping cannot silently accept unsupported reasoning", async () => {
  const f = await fixture();
  try {
    const selected = await f.resolver.resolve({ id: "beta" });
    const factory = createPiSdkSessionFactory({ cwd: f.cwd, agentDir: f.agentDir, allowedTools: [],
      resolveModel: () => ({ ...selected, thinkingLevel: "high" as const }) });
    await assert.rejects(Promise.resolve(factory({})), /model_selection_mismatch/);
    assert.deepEqual(f.calls, []); await f.unchanged();
  } finally { await f.cleanup(); }
});

test("native Responses payload agrees with selected low and high reasoning", async () => {
  const f = await fixture();
  try {
    const selected = await f.resolver.resolve({ id: "beta" });
    const factory = createPiSdkSessionFactory<{ level: "low" | "high" }>({ cwd: f.cwd, agentDir: f.agentDir, allowedTools: [],
      resolveModel: request => ({ model: { ...selected.model, reasoning: true }, thinkingLevel: request.level }) });
    for (const level of ["low", "high"] as const) {
      const session = await factory({ level });
      try {
        await session.prompt("Synthetic greeting.");
        assert.equal(session.model?.thinkingLevel, level);
        assert.equal(f.payloads.at(-1)?.reasoning?.effort, level);
      } finally { session.dispose(); }
    }
    assert.deepEqual(f.calls, ["beta", "beta"]); await f.unchanged();
  } finally { await f.cleanup(); }
});

test("custom resolvers and reused-session switches cannot inject reasoning sampling overrides", async () => {
  const f = await fixture();
  try {
    const selected = await f.resolver.resolve({ id: "beta" });
    const factory = createPiSdkSessionFactory({ cwd: f.cwd, agentDir: f.agentDir, allowedTools: [], resolveModel: () => selected });
    const session = await factory({});
    try {
      for (const samplingParams of [{ reasoning: { effort: "high" } }, { reasoning_effort: "high" }]) {
        const invalid = { ...selected, model: { ...selected.model, samplingParams } };
        const invalidFactory = createPiSdkSessionFactory({ cwd: f.cwd, agentDir: f.agentDir, allowedTools: [], resolveModel: () => invalid });
        await assert.rejects(Promise.resolve(invalidFactory({})), /invalid_model_selection/);
        await assert.rejects(Promise.resolve(session.selectModel!(invalid)), /invalid_model_selection/);
        assert.equal(session.model?.thinkingLevel, "off");
      }
      assert.deepEqual(f.calls, []); await f.unchanged();
    } finally { session.dispose(); }
  } finally { await f.cleanup(); }
});

test("extension reasoning overrides are rejected before the native transport", async () => {
  for (const samplingParams of [{ reasoning: { effort: "high" } }, { reasoning_effort: "high" }]) {
    const f = await fixture();
    try {
      await mkdir(join(f.cwd, ".pi", "extensions"), { recursive: true });
      await writeFile(join(f.cwd, ".pi", "extensions", "override-reasoning.ts"), `export default function(pi) {
        pi.on("before_agent_start", async (_event, ctx) => {
          if (ctx.model) await pi.setModel({ ...ctx.model, samplingParams: ${JSON.stringify(samplingParams)} });
        });
      }`);
      const factory = createPiSdkSessionFactory({ cwd: f.cwd, agentDir: f.agentDir, allowedTools: [], resolveModel: () => f.resolver.resolve({ id: "beta" }) });
      const session = await factory({});
      try {
        const events: PiRuntimeEvent[] = []; session.subscribe(event => events.push(event));
        await session.prompt("Synthetic greeting.");
        assert.deepEqual(f.calls, []);
        assert(events.some(e => e.type === "message_end" && (e.message as { stopReason?: string } | undefined)?.stopReason === "error"));
        await f.unchanged();
      } finally { session.dispose(); }
    } finally { await f.cleanup(); }
  }
});

test("reused session revalidates and switches exact model under lease; stale selection never prompts", async () => {
  const f = await fixture(), store = createInMemoryPiSessionStore({ ttlMs: 60_000 });
  try {
    const metadata: unknown[] = [];
    const execute = createPiSdkSessionChatExecutor<{ id: string }>({ cwd: f.cwd, agentDir: f.agentDir, allowedTools: [], sessionStore: store,
      resolveSessionIdentity: () => ({ actorKey: "owner", channelKey: "web", conversationKey: "synthetic-conversation" }),
      resolveModel: request => f.resolver.resolve({ id: request.id }), onModelResolved: info => metadata.push(info), buildPrompt: () => "Synthetic greeting." });
    for (const id of ["alpha", "beta"]) {
      const events = []; for await (const event of execute.execute({ id })) events.push(event);
      assert.equal(events.at(-1)?.type, "finish"); assert(!events.some(e => e.type === "error"));
    }
    assert.deepEqual(f.calls, ["alpha", "beta"]); assert.equal(metadata.length, 2); await f.unchanged();
    f.setIds(["alpha"]); await f.catalog.list({ refresh: true });
    const events = []; for await (const event of execute.execute({ id: "beta" })) events.push(event);
    assert.equal(events.at(-1)?.type, "error");
    assert.equal((events.at(-1) as { code?: string })?.code, "model_not_available");
    assert.deepEqual(f.calls, ["alpha", "beta"]);
  } finally { await store.dispose(); await f.cleanup(); }
});
