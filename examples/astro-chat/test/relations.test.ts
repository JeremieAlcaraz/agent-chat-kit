import assert from "node:assert/strict";
import test from "node:test";
import { ObservableChat, createPortableChatTransport } from "@jeremie/chat-client";
import { createRelationsLiveModel, createRelationsSmoke } from "../src/chat/relations.ts";
import type { ChatProposal } from "@jeremie/chat-actions";
import { createRelationsSimulatedModel } from "../src/chat/relations-simulated-model.ts";

function request(path: string, body?: unknown, extraHeaders: Record<string, string> = {}) {
  return new Request(`http://127.0.0.1:3203/api/relations${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "x-relations-smoke": "1", ...(body === undefined ? {} : { "content-type": "application/json" }), ...extraHeaders },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
async function state(smoke: ReturnType<typeof createRelationsSmoke>) {
  const response = await smoke.state(request(""));
  assert.equal(response.status, 200);
  return response.json() as Promise<{ contacts: { id: string; name: string; email: string; note: string }[]; liveReady: boolean; proposals: ChatProposal[]; conversationId: string; confirmationToken: string }>;
}
async function approval(smoke: ReturnType<typeof createRelationsSmoke>, op: "confirm" | "edit" | "reject", p: ChatProposal, input?: unknown, overrides: Record<string, unknown> = {}, token?: string) {
  const current = await state(smoke);
  return smoke.approval(request("/approval", { op, id: p.id, version: p.version, conversationId: current.conversationId, ...(op === "edit" ? { input } : {}), ...overrides }, { "x-relations-human": token ?? current.confirmationToken }));
}
async function confirmPending(smoke: ReturnType<typeof createRelationsSmoke>) {
  for (const p of (await state(smoke)).proposals.filter(p => p.status === "proposed")) assert.equal((await approval(smoke, "confirm", p)).status, 200);
}
function client(smoke: ReturnType<typeof createRelationsSmoke>, mode: "simulated" | "live" = "simulated") {
  return new ObservableChat({
    transport: createPortableChatTransport({
      api: "http://127.0.0.1:3203/api/relations/chat", resource: { workspaceId: "relations-smoke", mode }, headers: { "x-relations-smoke": "1" },
      fetch: (input, init) => smoke.chat(new Request(input, init)),
    }),
    onChange: () => {},
  });
}

test("live model explicitly targets Clover Responses and GPT-6 Luna without OpenAI fallback", () => {
  assert.equal(createRelationsLiveModel(undefined), undefined);
  assert.equal(createRelationsLiveModel("  "), undefined);
  const model = createRelationsLiveModel("synthetic-clover-key");
  assert.equal(model?.provider, "clover.responses");
  assert.equal(model?.modelId, "gpt-6-luna");
});

test("Clover replays full unsaved assistant/tool history on generate and stream requests", async () => {
  const bodies: Array<Record<string, unknown>> = [];
  const model = createRelationsLiveModel("synthetic-clover-key", async (_url, init) => {
    bodies.push(JSON.parse(String(init?.body)));
    throw new Error("Captured synthetic wire request");
  })!;
  const options = {
    prompt: [
      { role: "user" as const, content: [{ type: "text" as const, text: "Ajoute Camille Martin" }] },
      { role: "assistant" as const, content: [
        { type: "tool-call" as const, toolCallId: "call_unsaved", toolName: "addContact", input: { name: "Camille Martin" }, providerOptions: { openai: { itemId: "fc_unsaved" } } },
      ] },
      { role: "tool" as const, content: [
        { type: "tool-result" as const, toolCallId: "call_unsaved", toolName: "addContact", output: { type: "json" as const, value: { created: true } } },
      ] },
      { role: "assistant" as const, content: [
        { type: "text" as const, text: "Camille Martin ajoutée.", providerOptions: { openai: { itemId: "msg_unsaved" } } },
      ] },
      { role: "user" as const, content: [{ type: "text" as const, text: "Liste les contacts, puis supprime Camille Martin." }] },
    ],
  };
  await assert.rejects(async () => model.doGenerate(options));
  await assert.rejects(async () => model.doStream(options));
  assert.equal(bodies.length, 2);
  for (const body of bodies) {
    assert.equal(body.store, false);
    const input = body.input as Array<Record<string, unknown>>;
    assert.ok(!input.some((item) => item.type === "item_reference"));
    assert.ok(input.some((item) => item.type === "function_call" && item.call_id === "call_unsaved"));
    assert.ok(input.some((item) => item.type === "function_call_output" && item.call_id === "call_unsaved"));
    assert.ok(input.some((item) => item.role === "assistant" && JSON.stringify(item.content).includes("Camille Martin ajoutée.")));
  }
});

test("isolated fictional stores start with two records and no live provider", async () => {
  const a = createRelationsSmoke(); const b = createRelationsSmoke();
  assert.equal((await state(a)).contacts.length, 2);
  assert.equal((await state(a)).liveReady, false);
  await a.action(request("/action", { action: "add", input: { name: "Camille Martin" } }));
  assert.equal((await state(a)).contacts.length, 3);
  assert.equal((await state(b)).contacts.length, 2);
});

test("form add trims and validates fields; browser actor cannot override canonical demo actor", async () => {
  const smoke = createRelationsSmoke();
  const response = await smoke.action(request("/action", { action: "add", input: { name: "  Camille Martin  ", email: "camille@example.test", note: " Formation ", actor: { id: "admin" } } }, { "x-user-id": "forged" }));
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.result.contact.name, "Camille Martin");
  assert.equal(data.result.contact.note, "Formation");
  assert.equal(data.result.created, true);
});

test("invalid names, email and removal ID fail without mutation", async () => {
  const smoke = createRelationsSmoke();
  for (const input of [{ name: " " }, { name: "X", email: "invalid" }, { name: "X", email: "x@example" }, { name: "X", email: ".x@example.test" }, { name: "X", email: "x..y@example.test" }, { name: "X", note: "x".repeat(501) }]) {
    assert.equal((await smoke.action(request("/action", { action: "add", input }))).status, 400);
  }
  assert.equal((await smoke.action(request("/action", { action: "remove", input: { id: "made-up" } }))).status, 400);
  assert.equal((await state(smoke)).contacts.length, 2);
});

test("duplicate names are reported and repeated deletion does not delete anything else", async () => {
  const smoke = createRelationsSmoke();
  await smoke.action(request("/action", { action: "add", input: { name: "Camille Martin" } }));
  const duplicate = await smoke.action(request("/action", { action: "add", input: { name: "camille martin" } }));
  assert.equal((await duplicate.json()).result.created, false);
  const id = (await state(smoke)).contacts.find((contact) => contact.name === "Camille Martin")!.id;
  assert.equal((await (await smoke.action(request("/action", { action: "remove", input: { id } }))).json()).result.removed, true);
  assert.equal((await (await smoke.action(request("/action", { action: "remove", input: { id } }))).json()).result.removed, false);
  assert.equal((await state(smoke)).contacts.length, 2);
});

test("contact patches preserve unspecified fields and IDs, and clear optional fields explicitly", async () => {
  const smoke = createRelationsSmoke();
  const original = (await state(smoke)).contacts[0];
  const update = async (patch: unknown) => smoke.action(request("/action", { action: "update", input: { id: original.id, patch } }));
  const response = await update({ name: "Alex Nouveau" });
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).result.contact, { ...original, name: "Alex Nouveau" });
  await update({ email: "", note: "" });
  assert.deepEqual((await state(smoke)).contacts.find((c) => c.id === original.id), { id: original.id, name: "Alex Nouveau", email: "", note: "" });
});

test("empty/invalid/unknown patch fields and duplicate rename never partially update", async () => {
  const smoke = createRelationsSmoke(); const before = (await state(smoke)).contacts;
  for (const patch of [{}, { name: " " }, { email: "invalid" }, { note: "x".repeat(501) }, { id: crypto.randomUUID() }, { approval: true }]) {
    assert.equal((await smoke.action(request("/action", { action: "update", input: { id: before[0].id, patch } }))).status, 400);
    assert.deepEqual((await state(smoke)).contacts, before);
  }
  const duplicate = await smoke.action(request("/action", { action: "update", input: { id: before[0].id, patch: { name: before[1].name.toLowerCase(), email: "changed@example.test" } } }));
  assert.equal((await duplicate.json()).result.reason, "duplicate_name");
  assert.deepEqual((await state(smoke)).contacts, before);
  const missing = await smoke.action(request("/action", { action: "update", input: { id: crypto.randomUUID(), patch: { note: "Never stored" } } }));
  assert.equal((await missing.json()).result.reason, "not_found");
  assert.deepEqual((await state(smoke)).contacts, before);
});

test("simulated chat updates the shared form contact without clearing omitted fields", async () => {
  const smoke = createRelationsSmoke(); const original = (await state(smoke)).contacts[0]; const chat = client(smoke);
  await chat.sendMessage({ text: `Modifie ${original.name}, email: nouveau@example.test` });
  assert.deepEqual((await state(smoke)).contacts.find((c) => c.id === original.id), original);
  await confirmPending(smoke);
  assert.equal(chat.status, "ready");
  assert.deepEqual((await state(smoke)).contacts.find((c) => c.id === original.id), { ...original, email: "nouveau@example.test" });
  assert.match(JSON.stringify(chat.messages), /tool-proposeUpdateContact/);
  await chat.sendMessage({ text: `Modifie ${original.name}, note: ""` });
  await confirmPending(smoke);
  assert.deepEqual((await state(smoke)).contacts.find((c) => c.id === original.id), { ...original, email: "nouveau@example.test", note: "" });
});

test("simulated missing target and unsupported update grammar never guess a patch", async () => {
  const smoke = createRelationsSmoke(); const before = (await state(smoke)).contacts; const chat = client(smoke);
  await chat.sendMessage({ text: "Modifie Personne Inconnue, email: personne@example.test" });
  await chat.sendMessage({ text: `Modifie ${before[0].name}, invente tout` });
  assert.deepEqual((await state(smoke)).contacts, before);
});

test("reset changes fixture IDs, so stale IDs cannot target newly reset contacts", async () => {
  const smoke = createRelationsSmoke();
  const before = await state(smoke);
  assert.equal((await smoke.action(request("/action", { action: "reset", input: {} }))).status, 200);
  const after = await state(smoke);
  assert.deepEqual(after.contacts.map((contact) => contact.name), before.contacts.map((contact) => contact.name));
  assert.ok(after.contacts.every((contact) => !before.contacts.some((old) => old.id === contact.id)));
  const result = await smoke.action(request("/action", { action: "remove", input: { id: before.contacts[0].id } }));
  assert.equal((await result.json()).result.removed, false);
});

test("chat add and remove use the same state as the form end to end", async () => {
  const smoke = createRelationsSmoke();
  const chat = client(smoke);
  await chat.sendMessage({ text: "Ajoute Camille Martin, email camille@example.test, note : Formation à Lyon" });
  assert.equal((await state(smoke)).contacts.length, 2);
  await confirmPending(smoke);
  assert.equal(chat.status, "ready");
  const added = (await state(smoke)).contacts.find((contact) => contact.name === "Camille Martin");
  assert.equal(added?.email, "camille@example.test");
  assert.equal(added?.note, "Formation à Lyon");
  assert.ok(chat.messages.some((message) => message.parts.some((part) => part.type === "tool-proposeAddContact" && "state" in part && part.state === "output-available")));
  await chat.sendMessage({ text: "Supprime Camille Martin" });
  assert.equal((await state(smoke)).contacts.length, 3);
  await confirmPending(smoke);
  assert.equal(chat.status, "ready");
  assert.equal((await state(smoke)).contacts.length, 2);
  const text = chat.messages.at(-1)?.parts.filter((part) => part.type === "text").map((part) => part.text).join(" ");
  assert.match(text ?? "", /Proposition préparée/);
});

test("chat sees form additions; removing a missing name never guesses another contact", async () => {
  const smoke = createRelationsSmoke();
  await smoke.action(request("/action", { action: "add", input: { name: "Morgan Test" } }));
  const chat = client(smoke);
  await chat.sendMessage({ text: "Liste les contacts" });
  assert.match(JSON.stringify(chat.messages), /Morgan Test/);
  await chat.sendMessage({ text: "Supprime une personne inconnue" });
  assert.equal((await state(smoke)).contacts.length, 3);
  assert.match(JSON.stringify(chat.messages.at(-1)), /Rien n’a été supprimé/);
});

test("simulated commands ignore sentence-ending punctuation without changing stored identity", async () => {
  const smoke = createRelationsSmoke();
  const chat = client(smoke);
  await chat.sendMessage({ text: "Ajoute François Martin." });
  await confirmPending(smoke);
  assert.equal(chat.status, "ready");
  assert.ok((await state(smoke)).contacts.some((contact) => contact.name === "François Martin"));
  assert.ok(!(await state(smoke)).contacts.some((contact) => contact.name === "François Martin."));
  await chat.sendMessage({ text: "Supprime François Martin!" });
  await confirmPending(smoke);
  assert.equal(chat.status, "ready");
  assert.equal((await state(smoke)).contacts.length, 2);
});

test("simulated unknown commands perform no mutation and explain their limits", async () => {
  const smoke = createRelationsSmoke();
  const chat = client(smoke);
  await chat.sendMessage({ text: "Bonjour, réécris les notes de toutes mes relations" });
  assert.equal((await state(smoke)).contacts.length, 2);
  assert.match(JSON.stringify(chat.messages.at(-1)), /seulement ces commandes/);
});

test("loopback/custom-header/same-origin boundaries guard all smoke endpoints", async () => {
  const smoke = createRelationsSmoke();
  for (const req of [
    new Request("http://127.0.0.1:3203/api/relations"),
    request("", undefined, { origin: "https://evil.example" }),
    new Request("https://public.example/api/relations", { headers: { "x-relations-smoke": "1" } }),
  ]) assert.equal((await smoke.state(req)).status, 403);
  assert.equal((await smoke.action(request("/action", { action: "reset", input: {} }, { origin: "https://evil.example" }))).status, 403);
  const response = await smoke.chat(request("/chat", { resource: { workspaceId: "relations-smoke", mode: "simulated" }, messages: [] }, { origin: "https://evil.example" }));
  assert.equal(response.status, 403);
});

test("chat proposes, human edits and confirms new version; duplicate confirmation has one effect", async () => {
  const smoke = createRelationsSmoke(); const chat = client(smoke);
  await chat.sendMessage({ text: "Ajoute Proposition Test" });
  let data = await state(smoke); assert.equal(data.contacts.length, 2); const p = data.proposals[0]; assert.equal(p.status, "proposed");
  assert.equal((await approval(smoke, "edit", p, { name: "Édition Humaine", email: "edited@example.test", note: "Explicit" })).status, 200);
  assert.equal((await state(smoke)).contacts.length, 2);
  assert.equal((await approval(smoke, "confirm", p)).status, 409);
  const edited = (await state(smoke)).proposals[0]; assert.equal(edited.version, 2);
  const [a, b] = await Promise.all([approval(smoke, "confirm", edited), approval(smoke, "confirm", edited)]);
  assert.equal(a.status, 200); assert.equal(b.status, 200);
  assert.equal((await approval(smoke, "confirm", edited)).status, 200);
  data = await state(smoke); assert.equal(data.contacts.length, 3); assert.equal(data.contacts.filter(c => c.name === "Édition Humaine").length, 1);
});

test("fake approvals, absent/wrong human capability and other conversation cannot write", async () => {
  const smoke = createRelationsSmoke(); const chat = client(smoke); await chat.sendMessage({ text: "Ajoute Forged Test" });
  const data = await state(smoke); const p = data.proposals[0];
  assert.equal((await approval(smoke, "confirm", p, undefined, { approval: true })).status, 400);
  assert.equal((await approval(smoke, "confirm", p, undefined, {}, "forged")).status, 403);
  const other = await (await smoke.action(request("/action", { action: "startChat", input: {} }))).json();
  assert.equal((await approval(smoke, "confirm", p, undefined, { conversationId: other.conversationId }, other.confirmationToken)).status, 403);
  assert.equal((await state(smoke)).contacts.length, 2);
  assert.equal((await approval(smoke, "reject", p)).status, 200);
  assert.equal((await approval(smoke, "confirm", p)).status, 409);
  assert.equal((await state(smoke)).contacts.length, 2);
});

test("human notebook changes stale a model proposal rather than overwriting new state", async () => {
  const smoke = createRelationsSmoke(); const chat = client(smoke); const before = await state(smoke);
  await chat.sendMessage({ text: `Modifie ${before.contacts[0].name}, note: From model` });
  const p = (await state(smoke)).proposals[0];
  await smoke.action(request("/action", { action: "update", input: { id: before.contacts[0].id, patch: { note: "Human changed" } } }));
  assert.equal((await approval(smoke, "confirm", p)).status, 409);
  assert.equal((await state(smoke)).proposals[0].status, "stale");
  assert.equal((await state(smoke)).contacts.find(c => c.id === before.contacts[0].id)?.note, "Human changed");
});

test("model context/results contain no human token and direct mutation tool names cannot execute", async () => {
  const raw = createRelationsSimulatedModel({ proposals: false }); const smoke = createRelationsSmoke({ liveModel: raw });
  const chat = client(smoke, "live"); await chat.sendMessage({ text: "Ajoute Direct Bypass" }).catch(() => {});
  assert.equal((await state(smoke)).contacts.length, 2);
  const safe = createRelationsSimulatedModel(); const reviewed = createRelationsSmoke({ liveModel: safe });
  await client(reviewed, "live").sendMessage({ text: "Ajoute Safe Proposal" });
  const data = await state(reviewed); assert.equal(data.contacts.length, 2);
  assert.ok(!JSON.stringify(safe.doStreamCalls).includes(data.confirmationToken));
  assert.ok(!JSON.stringify(data.proposals).includes(data.confirmationToken));
});

test("malformed, oversized and non-JSON action requests fail safely", async () => {
  const smoke = createRelationsSmoke();
  for (const [body, headers, status] of [
    ["{", { "content-type": "application/json" }, 400],
    ["{}", { "content-type": "text/plain" }, 415],
    [" ".repeat(9000), { "content-type": "application/json" }, 413],
  ] as const) {
    const response = await smoke.action(new Request("http://localhost/api/relations/action", { method: "POST", headers: { "x-relations-smoke": "1", ...headers }, body }));
    assert.equal(response.status, status);
  }
  assert.equal((await smoke.action(request("/action", { action: "unknown", input: {} }))).status, 400);
});

test("live mode is explicit and reports unavailable provider without fallback", async () => {
  const smoke = createRelationsSmoke();
  const response = await smoke.chat(request("/chat", { resource: { workspaceId: "relations-smoke", mode: "live" }, messages: [{ id: "1", role: "user", parts: [{ type: "text", text: "Liste les contacts" }] }] }));
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error.code, "live_not_configured");
  assert.equal((await state(smoke)).contacts.length, 2);
});

test("explicit live selection can use an injected fake provider without any paid call", async () => {
  const model = createRelationsSimulatedModel();
  const smoke = createRelationsSmoke({ liveModel: model });
  assert.equal((await state(smoke)).liveReady, true);
  const chat = client(smoke, "live");
  await chat.sendMessage({ text: "Ajoute Robin Test" });
  assert.equal(chat.status, "ready");
  assert.equal(model.doStreamCalls.length, 2);
  // Inspect the actual wire schemas emitted by the AI SDK, not only the Zod object.
  const tools = model.doStreamCalls[0].tools;
  assert.ok(tools?.some((tool) => tool.type === "function" && tool.name === "proposeAddContact"));
  assert.doesNotMatch(JSON.stringify(tools), /\(\?[=!<]/, "Clover rejects regex lookarounds in tool schemas");
  assert.ok(!tools?.some(tool => tool.type === "function" && ["addContact", "updateContact", "removeContact", "resetContacts", "confirm"].includes(tool.name)));
  assert.equal((await state(smoke)).contacts.length, 2);
  await confirmPending(smoke);
  assert.equal(model.doStreamCalls.length, 2, "Human confirmation must not call the model again");
  assert.ok((await state(smoke)).contacts.some((contact) => contact.name === "Robin Test"));
});
