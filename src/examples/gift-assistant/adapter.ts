import { defineChatAdapter } from "@jeremie/chat-core";
import type { UIMessage } from "ai";
import { z } from "zod";
import { contactContextSchema, type ContactContext } from "./contact-context";

export type GiftAssistantActor = { id: string };
export type GiftAssistantResource = {
  contactId: string;
};

function buildGiftAssistantPrompt(contact: ContactContext) {
  const notes = contact.notes.map((note) => `- ${note.label}: ${note.detail}`).join("\n");

  return `You are a thoughtful relationship assistant. Help only with the selected contact, ${contact.name}.
Use only the contact facts below; do not invent personal details. Offer three concise, considerate gift ideas when asked. Do not give medical, veterinary, or accessibility advice; if health is mentioned, keep suggestions non-medical.
When the user asks to remember a new fact, call addContactNote with a short note in English. Do not call it for a suggestion alone.

Selected contact:
${contact.name}, ${contact.age}, ${contact.relationship}, ${contact.occupation}, ${contact.location}
Notes:
${notes}`;
}

const giftAssistantTools = {
  addContactNote: {
    description: "Add a new factual note to the currently selected contact.",
    inputSchema: z.object({
      note: z.string().min(3).max(180).describe("A concise factual note to remember."),
    }),
    outputSchema: z.string(),
  },
};

export const giftAssistantAdapter = defineChatAdapter<
  GiftAssistantActor,
  GiftAssistantResource,
  ContactContext,
  UIMessage,
  typeof giftAssistantTools
>({
  id: "gift-assistant",
  contextSchema: contactContextSchema,
  buildSystemPrompt: buildGiftAssistantPrompt,
  tools: giftAssistantTools,
});
