import { defineChatAdapter } from "@jeremie/chat-core";
import type { UIMessage } from "ai";
import { z } from "zod";
import { contactContextSchema, type ContactContext } from "./contact-context.ts";

export type GiftAssistantActor = { id: string };
export type GiftAssistantResource = {
  contactId: string;
};

function buildGiftAssistantPrompt(contact: ContactContext) {
  const notes = contact.notes.map((note) => `- ${note.label}: ${note.detail}`).join("\n");

  return `You are a thoughtful relationship assistant. Help only with the selected contact, ${contact.name}.
Use only the contact facts below; do not invent personal details. Offer three concise, considerate gift ideas when asked. Do not give medical, veterinary, or accessibility advice; if health is mentioned, keep suggestions non-medical.
This is a read-only SDK demonstration. Before suggesting gifts, call readContactInterests to consult the contact's interests. Never claim to save, update or remember notes: no write tool is available. Respond in the user's language, using readable Markdown.

Selected contact:
${contact.name}, ${contact.age}, ${contact.relationship}, ${contact.occupation}, ${contact.location}
Notes:
${notes}`;
}

const giftAssistantTools = {
  readContactInterests: {
    description: "Read the selected contact's interests before suggesting gifts. Read-only; no notes are changed.",
    inputSchema: z.object({}).strict(),
    outputSchema: z.object({ interests: z.array(z.string().max(180)).max(12) }),
    execute: (_input: Record<string, never>, { context }: { context: ContactContext }) => ({
      interests: context.notes.filter(note => note.label === "Interest").map(note => note.detail.slice(0, 180)).slice(0, 12),
    }),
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
