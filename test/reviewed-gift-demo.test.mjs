import assert from "node:assert/strict";
import { test } from "node:test";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { createReviewedGiftDemo } from "../src/examples/gift-assistant/reviewed-demo.server.ts";
import { demoSessionSchema, demoStateSchema } from "../src/examples/gift-assistant/reviewed-demo-contract.ts";

const origin = "http://127.0.0.1:3204";
const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 1, text: 1, reasoning: undefined } };
function setup() {
  const seen = []; let now = 1000, count = 0;
  const demo = createReviewedGiftDemo({ clock: () => now, model: () => new MockLanguageModelV4({ doStream: async options => {
    seen.push(options);
    const hasResult = options.prompt.at(-1)?.role === "tool";
    const chunks = hasResult ? [{ type: "text-start", id: "text" }, { type: "text-delta", id: "text", delta: "Proposition prête, utilise la carte." }, { type: "text-end", id: "text" }]
      : [{ type: "tool-call", toolCallId: `call-${++count}`, toolName: "proposeDemoNote", input: JSON.stringify({ note: `Note fictive ${count}` }) }];
    return { stream: simulateReadableStream({ chunks: [...chunks, { type: "finish", finishReason: { unified: hasResult ? "stop" : "tool-calls", raw: undefined }, usage }], initialDelayInMs: 0, chunkDelayInMs: 0 }) };
  } }) });
  function req(method, session, data, headers = {}) {
    return new Request(origin + "/api/chat/reviewed", { method, headers: { "x-gift-demo": "1", origin, ...(data ? { "content-type": "application/json" } : {}), ...(session ? { "x-demo-conversation": session.conversationId, "x-demo-human": session.humanToken } : {}), ...headers }, ...(data ? { body: JSON.stringify(data) } : {}) });
  }
  const state = async s => demoStateSchema.parse(await (await demo.get(req("GET", s))).json());
  const session = async () => demoSessionSchema.parse(await (await demo.post(req("POST", undefined, { op: "session" }))).json());
  async function propose(s) {
    const response = await demo.chat(new Request(origin + "/api/chat/reviewed/message", { method: "POST", headers: { "x-gift-demo": "1", "x-demo-chat": s.chatToken, "content-type": "application/json", origin }, body: JSON.stringify({ resource: { contactId: "mila-demo", conversationId: s.conversationId }, messages: [{ id: crypto.randomUUID(), role: "user", parts: [{ type: "text", text: "Prépare une note fictive." }] }] }) }));
    assert.equal(response.status, 200); const stream = await response.text();
    assert(!stream.includes(s.humanToken) && !stream.includes(s.chatToken));
    assert(stream.includes("proposalId")); return (await state(s)).proposals.at(-1);
  }
  return { demo, req, state, session, propose, seen, advance: ms => { now += ms; } };
}

test("real approval controller via HTTP: proposal is not an effect, human confirm is required and duplicate confirm is cached", async () => {
  const t = setup(), s = await t.session(), p = await t.propose(s);
  assert.equal((await t.state(s)).note, ""); assert.equal(p.status, "pending"); assert.equal(p.changes[0].after, "Note fictive 1");
  const post = { op: "confirm", id: p.id, version: p.version };
  assert.equal((await t.demo.post(t.req("POST", undefined, post))).status, 403);
  assert.equal((await t.demo.post(t.req("POST", s, post, { "x-demo-human": s.chatToken }))).status, 403);
  assert.equal((await t.demo.post(t.req("POST", s, { ...post, approved: true }))).status, 409);
  assert.equal((await t.state(s)).note, "");
  const results = await Promise.all([t.demo.post(t.req("POST", s, post)), t.demo.post(t.req("POST", s, post))]);
  assert(results.every(r => r.status === 200));
  let v = await t.state(s); assert.equal(v.note, "Note fictive 1"); assert.equal(v.revision, 2); assert.equal(v.proposals[0].status, "applied");
  assert.equal((await t.demo.post(t.req("POST", s, post))).status, 200);
  assert.equal((await t.state(s)).revision, 2);
  const serialized = JSON.stringify(t.seen); assert(!serialized.includes(s.humanToken) && !serialized.includes(s.chatToken));
  assert.deepEqual(t.seen[0].tools.map(tool => tool.name).sort(), ["proposeDemoNote", "readContactInterests"]);
  assert(!JSON.stringify(v).includes(s.humanToken));
});

test("reject, expiry and stale target revision are explicit and do not write the scratchpad", async () => {
  const t = setup(), s = await t.session(), rejected = await t.propose(s);
  assert.equal((await t.demo.post(t.req("POST", s, { op: "reject", id: rejected.id, version: rejected.version }))).status, 200);
  assert.equal((await t.state(s)).note, ""); assert.equal((await t.state(s)).proposals[0].status, "rejected");
  const first = await t.propose(s), second = await t.propose(s);
  assert.equal((await t.demo.post(t.req("POST", s, { op: "confirm", id: first.id, version: first.version + 1 }))).status, 409);
  await t.demo.post(t.req("POST", s, { op: "confirm", id: first.id, version: first.version }));
  assert.equal((await t.demo.post(t.req("POST", s, { op: "confirm", id: second.id, version: second.version }))).status, 409);
  assert.equal((await t.state(s)).proposals.at(-1).status, "stale"); assert.equal((await t.state(s)).revision, 2);
  const expired = await t.propose(s); t.advance(300_001);
  assert.equal((await t.demo.post(t.req("POST", s, { op: "confirm", id: expired.id, version: expired.version }))).status, 409);
  assert.equal((await t.state(s)).proposals.at(-1).status, "expired"); assert.equal((await t.state(s)).revision, 2);
});

test("scopes/capabilities/origin are isolated; reads do not create or re-execute actions", async () => {
  const t = setup(), a = await t.session(), b = await t.session(), p = await t.propose(a);
  assert.equal((await t.demo.post(t.req("POST", b, { op: "confirm", id: p.id, version: p.version }))).status, 409);
  assert.equal((await t.demo.get(t.req("GET", a, undefined, { origin: "https://foreign.example" }))).status, 403);
  assert.equal((await t.demo.get(t.req("GET", a, undefined, { "x-demo-human": "é".repeat(36) }))).status, 403);
  const before = await t.state(a); assert.deepEqual(await t.state(a), before);
  assert.equal((await t.state(b)).note, ""); assert.equal((await t.state(b)).proposals.length, 0);
  const unguarded = new Request(origin + "/api/chat/reviewed", { method: "POST", body: JSON.stringify({ op: "session" }), headers: { "content-type": "application/json" } });
  assert.equal((await t.demo.post(unguarded)).status, 403);
  const normalized = new Request('http://localhost:3204/api/chat/reviewed', { method: 'POST', headers: { 'x-gift-demo': '1', host: '127.0.0.1:3204', origin, 'content-type': 'application/json' }, body: JSON.stringify({ op: 'session' }) });
  assert.equal((await t.demo.post(normalized)).status, 200, 'Framework localhost normalization must preserve validated browser Host/Origin');
  const foreignHost = new Request('http://localhost:3204/api/chat/reviewed', { method: 'POST', headers: { 'x-gift-demo': '1', host: 'foreign.example', origin: 'http://foreign.example', 'content-type': 'application/json' }, body: JSON.stringify({ op: 'session' }) });
  assert.equal((await t.demo.post(foreignHost)).status, 403);
});
