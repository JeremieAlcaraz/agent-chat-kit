const assert = require("node:assert/strict");
const {
  contactNotesStorageKey,
  loadPersistedNotes,
  savePersistedNotes,
} = require("../src/examples/gift-assistant/contact-notes-storage.ts");
const { createContactContext } = require("../src/examples/gift-assistant/contact-context.ts");

const values = new Map();
const storage = {
  getItem(key) { return values.get(key) ?? null; },
  setItem(key, value) { values.set(key, value); },
};

const notes = {
  "emilie-jacquemot": [{ id: "handmade", label: "Preference", detail: "Likes handmade objects." }],
};

savePersistedNotes(storage, notes);
assert.deepStrictEqual(loadPersistedNotes(storage), notes);

storage.setItem(contactNotesStorageKey, "not-json");
assert.deepStrictEqual(loadPersistedNotes(storage), {});

const context = createContactContext({
  id: "ada",
  name: "Ada",
  age: 32,
  relationship: "Colleague",
  occupation: "Engineer",
  location: "Paris",
  notes: [],
}, notes.ada ?? []);
assert.deepStrictEqual(context.notes, []);
assert.equal(context.name, "Ada");

console.log("gift assistant persistence and context tests passed");
