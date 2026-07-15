import type { Contact, ContactNote } from "@/lib/contact-domain";
import { z } from "zod";

export const contactNoteContextSchema = z.object({
  detail: z.string().min(1).max(180),
  id: z.string().min(1),
  label: z.string().min(1).max(80),
});

export const contactContextSchema = z.object({
  age: z.number().int().nonnegative(),
  id: z.string().min(1),
  location: z.string().min(1).max(160),
  name: z.string().min(1).max(160),
  notes: z.array(contactNoteContextSchema).max(100),
  occupation: z.string().min(1).max(160),
  relationship: z.string().min(1).max(160),
});

export type ContactContext = z.infer<typeof contactContextSchema>;

export function createContactContext(contact: Contact, notes: ContactNote[]): ContactContext {
  return {
    age: contact.age,
    id: contact.id,
    location: contact.location,
    name: contact.name,
    notes: notes.map((note) => ({ id: note.id, label: note.label, detail: note.detail })),
    occupation: contact.occupation,
    relationship: contact.relationship,
  };
}
