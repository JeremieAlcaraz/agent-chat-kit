import type { ContactNote } from "@/lib/contact-domain";
import { z } from "zod";

export const contactNotesStorageKey = "relational-ai-chat-lab.contact-notes.v1";

const persistedNoteSchema = z.object({
  detail: z.string().min(1).max(180),
  id: z.string().min(1),
  label: z.string().min(1).max(80),
});

const persistedNotesSchema = z.record(z.string().min(1), z.array(persistedNoteSchema).max(100));

export type NotesByContact = Record<string, ContactNote[]>;

type StorageAdapter = Pick<Storage, "getItem" | "setItem">;

export function parsePersistedNotes(value: string | null): NotesByContact {
  if (!value) return {};

  try {
    return persistedNotesSchema.parse(JSON.parse(value));
  } catch {
    return {};
  }
}

export function loadPersistedNotes(storage: StorageAdapter): NotesByContact {
  return parsePersistedNotes(storage.getItem(contactNotesStorageKey));
}

export function savePersistedNotes(storage: StorageAdapter, notes: NotesByContact) {
  storage.setItem(contactNotesStorageKey, JSON.stringify(notes));
}
