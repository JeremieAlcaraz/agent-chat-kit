import { openai } from "@ai-sdk/openai";
import { createAiSdkUIMessageResponse } from "@jeremie/chat-ai-sdk";
import type { UIMessage } from "ai";
import { z } from "zod";
import {
  giftAssistantResourceSchema,
  giftAssistantRuntime,
} from "@/examples/gift-assistant/runtime";

export const maxDuration = 30;

const requestSchema = z.object({
  resource: giftAssistantResourceSchema,
  messages: z.array(z.unknown()),
});

export async function POST(request: Request) {
  const body = requestSchema.parse(await request.json());

  return createAiSdkUIMessageResponse({
    runtime: giftAssistantRuntime,
    request: {
      actor: { id: "local-demo-user" },
      resource: body.resource,
      messages: body.messages as UIMessage[],
    },
    model: openai(process.env.OPENAI_MODEL ?? "gpt-4.1-mini"),
    maxSteps: 3,
  });
}
