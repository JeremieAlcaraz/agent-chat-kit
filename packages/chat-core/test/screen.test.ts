import assert from "node:assert/strict";
import test from "node:test";
import { snapshotChatScreen, bindChatTurn, assertChatTurn, localChatDestination, parseChatPresentationEvent, ChatScreenValidationError } from "../src/screen.ts";
const screen = () => ({ version: 1, view: "person", selectedIds: ["fictional-person"], filters: { query: "fictional" }, locale: "fr-FR", timeZone: "Europe/Paris", tabId: "tab-a", conversationId: "thread-a", turnId: "turn-a" });
const scope = { actorId: "server-actor", resourceId: "server-workspace" };

test("screen is bounded, copied and deeply frozen per turn", () => {
  const raw = screen(); const saved = snapshotChatScreen(raw, ["person", "people"]);
  raw.selectedIds[0] = "another-person"; raw.filters.query = "changed";
  assert.equal(saved.selectedIds[0], "fictional-person"); assert.equal(saved.filters.query, "fictional");
  assert.ok(Object.isFrozen(saved) && Object.isFrozen(saved.selectedIds) && Object.isFrozen(saved.filters));
  assert.throws(() => snapshotChatScreen({ ...screen(), actorId: "forged" }, ["person"]), ChatScreenValidationError);
  assert.throws(() => snapshotChatScreen({ ...screen(), records: [{ secret: "fictional" }] }, ["person"]), ChatScreenValidationError);
});

test("invalid views, timezone, excessive filters/IDs and object data are refused", () => {
  for (const invalid of [{view:"external"},{timeZone:"not-a-zone"},{selectedIds:Array(11).fill("person")},{filters:{dump:{name:"fictional"}}},{filters:{q:"x".repeat(201)}},{tabId:"https://external.invalid"}]) {
    assert.throws(() => snapshotChatScreen({...screen(),...invalid},["person"]),ChatScreenValidationError);
  }
});

test("server binding isolates actor/workspace/tab/thread/turn", () => {
  const saved=snapshotChatScreen(screen(),["person"]); const expected=bindChatTurn(scope,saved);
  assertChatTurn(expected,expected);
  for(const key of ["actorId","resourceId","tabId","conversationId","turnId"] as const) assert.throws(()=>assertChatTurn({...expected,[key]:"another"},expected),ChatScreenValidationError);
});

test("external and encoded/traversal navigation cannot become executable URLs", () => {
  assert.equal(localChatDestination("/contact/fictional-person"),"/contact/fictional-person");
  for(const url of ["https://external.invalid","//external.invalid","/../settings","/a/./b","/a%2fb","/a\\b","/x?redirect=external","/x#script","javascript:alert(1)"]) assert.throws(()=>localChatDestination(url),ChatScreenValidationError);
});

test("shared v1 presentation forms are neutral data, enforce binding and fields", () => {
  const binding=bindChatTurn(scope,snapshotChatScreen(screen(),["person"]));
  const values=[{type:"references",references:[{id:"ref",label:"Fictional source",destination:"/contact/fictional-person"}]},{type:"proposal",proposalId:"proposal",actionId:"updatePerson",revision:1},{type:"operation",operationId:"operation",status:"uncertain"},{type:"invalidate",keys:["people"]},{type:"navigate",destination:"/people"}];
  for(const value of values){const parsed=parseChatPresentationEvent({version:1,binding,...value},binding);assert.ok(Object.isFrozen(parsed));assert.equal(JSON.parse(JSON.stringify(parsed)).type,value.type);}
  assert.throws(()=>parseChatPresentationEvent({version:1,binding,type:"navigate",destination:"//external"},binding),ChatScreenValidationError);
  assert.throws(()=>parseChatPresentationEvent({version:1,binding:{...binding,conversationId:"other"},type:"invalidate",keys:["people"]},binding),ChatScreenValidationError);
  assert.throws(()=>parseChatPresentationEvent({version:1,binding,type:"operation",operationId:"op",status:"applied",html:"<script>"},binding),ChatScreenValidationError);
});
