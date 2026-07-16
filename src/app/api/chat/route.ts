import { openai } from "@ai-sdk/openai";
import { createChatRouteHandler } from "@/chat/server";
import { giftAssistantAdapter } from "@/examples/gift-assistant/adapter";

export const maxDuration = 30;

export const POST = createChatRouteHandler({
  adapter: giftAssistantAdapter,
  model: openai(process.env.OPENAI_MODEL ?? "gpt-4.1-mini"),
  maxSteps: 3,
});
