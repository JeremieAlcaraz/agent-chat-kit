import { createGiftAssistantModel } from "@/examples/gift-assistant/model";
import { createAiSdkUIMessageResponse } from "@jeremie/chat-ai-sdk";
import { createChatHttpHandler } from "@jeremie/chat-http";
import {
  giftAssistantResourceSchema,
  giftAssistantRuntime,
} from "@/examples/gift-assistant/runtime";

export const maxDuration = 30;

export const POST = createChatHttpHandler({
  resourceSchema: giftAssistantResourceSchema,
  resolveActor: () => ({ id: "local-demo-user" }),
  execute: ({ actor, resource, messages, abortSignal, metadata }) =>
    createAiSdkUIMessageResponse({
      runtime: giftAssistantRuntime,
      request: { actor, resource, messages, abortSignal, metadata },
      model: createGiftAssistantModel(process.env.CLOVER_API_KEY),
      maxSteps: 3,
    }),
});
