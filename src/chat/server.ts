import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai";
import { z } from "zod";
import type { ChatRuntime } from "./contracts";

/**
 * Creates a framework-route handler from a domain adapter.
 * The runtime owns streaming; the adapter owns the domain prompt and tools.
 */
export function createChatRouteHandler<Context>(runtime: ChatRuntime<Context>) {
  const requestSchema = z.object({
    context: runtime.adapter.contextSchema,
    messages: z.array(z.unknown()),
  });

  return async function POST(request: Request) {
    const body = requestSchema.parse(await request.json());
    const result = streamText<any>({
      model: runtime.model,
      system: runtime.adapter.buildSystemPrompt(body.context),
      messages: await convertToModelMessages(body.messages as UIMessage[]),
      stopWhen: isStepCount(runtime.maxSteps ?? 3),
      tools: runtime.adapter.tools as any,
    });

    return createUIMessageStreamResponse({
      stream: toUIMessageStream({ stream: result.stream }),
    });
  };
}
