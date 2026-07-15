import { contactContextSchema, type ContactContext } from "@/lib/contact-context";
import { openai } from "@ai-sdk/openai";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  tool,
  toUIMessageStream,
  type UIMessage,
} from "ai";
import { z } from "zod";

export const maxDuration = 30;

const chatRequestSchema = z.object({
  context: contactContextSchema,
  messages: z.array(z.unknown()),
});

function buildSystemPrompt(contact: ContactContext) {
  const notes = contact.notes.map((note) => `- ${note.label}: ${note.detail}`).join("\n");

  return `You are a thoughtful relationship assistant. Help only with the selected contact, ${contact.name}.
Use only the contact facts below; do not invent personal details. Offer three concise, considerate gift ideas when asked. Do not give medical, veterinary, or accessibility advice; if health is mentioned, keep suggestions non-medical.
When the user asks to remember a new fact, call addContactNote with a short note in English. Do not call it for a suggestion alone.

Selected contact:
${contact.name}, ${contact.age}, ${contact.relationship}, ${contact.occupation}, ${contact.location}
Notes:
${notes}`;
}

export async function POST(request: Request) {
  const body = chatRequestSchema.parse(await request.json());
  const messages = body.messages as UIMessage[];

  const result = streamText({
    model: openai(process.env.OPENAI_MODEL ?? "gpt-4.1-mini"),
    system: buildSystemPrompt(body.context),
    messages: await convertToModelMessages(messages),
    stopWhen: isStepCount(3),
    tools: {
      addContactNote: tool({
        description: "Add a new factual note to the currently selected contact.",
        inputSchema: z.object({
          note: z.string().min(3).max(180).describe("A concise factual note to remember."),
        }),
      }),
    },
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({ stream: result.stream }),
  });
}
