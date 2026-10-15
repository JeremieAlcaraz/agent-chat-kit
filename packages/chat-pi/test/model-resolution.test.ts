import assert from "node:assert/strict";
import test from "node:test";
import { createCloverModelCatalog, createCloverModelResolver, modelMetadata, CloverModelError } from "../dist/index.js";

function model(id: string) {
  return { provider: "clover", id, name: id, api: "openai-responses" as const, baseUrl: "https://clover.example/v1", reasoning: false,
    input: ["text" as const], contextWindow: 8000, maxTokens: 1000, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
}
function fixture() {
  let ids = ["alpha", "gpt-name-does-not-imply-capabilities"];
  const catalog = createCloverModelCatalog({ baseUrl: "https://clover.example/v1", getApiKey: () => "synthetic-key",
    fetch: async () => Response.json({ data: ids.map(id => ({ id, reasoning: true })) }) });
  return { catalog, setIds(next: string[]) { ids = next; } };
}
const code = (c: string) => (e: unknown) => e instanceof CloverModelError && e.code === c;

test("dynamic IDs resolve through explicit profiles; removal after refresh refuses", async () => {
  const f = fixture(); const resolver = createCloverModelResolver({ catalog: f.catalog, provider: "clover", resolveProfile: id => ({ model: model(id) }) });
  assert.equal((await resolver.resolve({ id: "alpha" })).model.id, "alpha");
  f.setIds(["new-model"]);
  assert.equal((await resolver.resolve({ id: "new-model" }, { refresh: true })).model.id, "new-model");
  await assert.rejects(resolver.resolve({ id: "alpha" }), code("model_not_available"));
});

test("discovery never supplies protocol or reasoning capabilities from IDs or arbitrary fields", async () => {
  const f = fixture();
  await assert.rejects(createCloverModelResolver({ catalog: f.catalog, provider: "clover", resolveProfile: () => undefined }).resolve({ id: "alpha" }), code("model_capabilities_unavailable"));
  const resolver = createCloverModelResolver({ catalog: f.catalog, provider: "clover", resolveProfile: id => ({ model: model(id) }) });
  await assert.rejects(resolver.resolve({ id: "gpt-name-does-not-imply-capabilities", thinkingLevel: "high" }), code("model_reasoning_unsupported"));
});

test("wrong provider, identity, endpoint and protocol refuse without fallback", async () => {
  for (const override of [{ provider: "openai" }, { id: "other" }, { baseUrl: "https://other.example/v1" }, { api: "openai-completions" as const }, { samplingParams: { model: "other" } }]) {
    const f = fixture();
    const resolver = createCloverModelResolver({ catalog: f.catalog, provider: "clover", requiredApi: "openai-responses", resolveProfile: id => ({ model: { ...model(id), ...override } }) });
    await assert.rejects(resolver.resolve({ id: "alpha" }), code("model_incompatible"));
  }
});

test("reasoning sampling overrides refuse even off or explicitly supported selections", async () => {
  for (const samplingParams of [{ reasoning: { effort: "high" } }, { reasoning_effort: "high" }, { reasoning: undefined }]) {
    const f = fixture();
    const profile = { model: { ...model("alpha"), reasoning: true, samplingParams }, thinkingLevels: ["off", "low"] as const };
    const resolver = createCloverModelResolver({ catalog: f.catalog, provider: "clover", resolveProfile: () => profile });
    for (const thinkingLevel of ["off", "low"] as const) {
      await assert.rejects(resolver.resolve({ id: "alpha", thinkingLevel }), code("model_incompatible"));
      assert.throws(() => modelMetadata({ model: profile.model, thinkingLevel }), code("invalid_model_selection"));
    }
  }
});

test("unrelated sampling parameters remain supported", async () => {
  const f = fixture();
  const resolver = createCloverModelResolver({ catalog: f.catalog, provider: "clover", resolveProfile: id => ({ model: { ...model(id), samplingParams: { temperature: 0.3 } } }) });
  const selected = await resolver.resolve({ id: "alpha" });
  assert.deepEqual(selected.model.samplingParams, { temperature: 0.3 }); assert.equal(modelMetadata(selected).thinkingLevel, "off");
});

test("only explicitly declared reasoning levels are selectable; profiles are copied", async () => {
  const f = fixture(), profile = { model: { ...model("alpha"), reasoning: true }, thinkingLevels: ["off", "high"] as const };
  const resolver = createCloverModelResolver({ catalog: f.catalog, provider: "clover", resolveProfile: () => profile });
  const selected = await resolver.resolve({ id: "alpha", thinkingLevel: "high" });
  assert.equal(selected.thinkingLevel, "high");
  selected.model.id = "mutated"; assert.equal(profile.model.id, "alpha");
  await assert.rejects(resolver.resolve({ id: "alpha", thinkingLevel: "medium" }), code("model_reasoning_unsupported"));
  assert.deepEqual(modelMetadata({ ...selected, model: profile.model }), { id: "alpha", provider: "clover", api: "openai-responses", thinkingLevel: "high" });
});

test("cancellation bounds a stalled server profile lookup", async () => {
  const f = fixture(), controller = new AbortController();
  const resolver = createCloverModelResolver({ catalog: f.catalog, provider: "clover", resolveProfile: () => new Promise(() => {}) });
  const pending = resolver.resolve({ id: "alpha" }, { signal: controller.signal });
  await new Promise(resolve => setImmediate(resolve)); controller.abort();
  await assert.rejects(pending, code("catalog_cancelled"));
});

test("profile errors stay opaque and cancellation after async profile lookup refuses", async () => {
  const f = fixture();
  await assert.rejects(createCloverModelResolver({ catalog: f.catalog, provider: "clover", resolveProfile: () => { throw new Error("private-canary"); } }).resolve({ id: "alpha" }), code("model_capabilities_unavailable"));
  const controller = new AbortController();
  const resolver = createCloverModelResolver({ catalog: f.catalog, provider: "clover", resolveProfile: id => { controller.abort(); return { model: model(id) }; } });
  await assert.rejects(resolver.resolve({ id: "alpha" }, { signal: controller.signal }), code("catalog_cancelled"));
});
