const assert = require("node:assert/strict");
const {
  contactNotesStorageKey,
  loadPersistedNotes,
  savePersistedNotes,
} = require("../lib/contact-notes-storage.ts");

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

console.log("contact notes storage tests passed");
