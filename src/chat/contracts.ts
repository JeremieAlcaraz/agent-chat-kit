import type { LanguageModel } from "ai";
import type { z } from "zod";

/**
 * The domain-specific pieces needed by the reusable chat runtime.
 * An application supplies one adapter per assistant use case.
 */
export type ChatAdapter<Context> = {
  contextSchema: z.ZodType<Context>;
  buildSystemPrompt: (context: Context) => string;
  tools: Record<string, unknown>;
};

export type ChatRuntime<Context> = {
  adapter: ChatAdapter<Context>;
  model: LanguageModel;
  maxSteps?: number;
};

export function defineChatAdapter<Context>(adapter: ChatAdapter<Context>) {
  return adapter;
}
