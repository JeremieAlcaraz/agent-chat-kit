import { createOpenAI } from "@ai-sdk/openai";
import { defaultSettingsMiddleware, wrapLanguageModel } from "ai";

/** Explicit private Clover policy, matching the existing Astro relations example. No public fallback. */
export function createGiftAssistantModel(apiKey: string | undefined, fetch?: typeof globalThis.fetch) {
  if (!apiKey?.trim()) throw new Error("Clover is not configured for this local demonstration.");
  return wrapLanguageModel({
    model: createOpenAI({ name: "clover", baseURL: "https://host.tailnet.example/v1", apiKey: apiKey.trim(), fetch }).responses("gpt-6-luna"),
    middleware: defaultSettingsMiddleware({ settings: { providerOptions: { openai: { store: false } } } }),
  });
}
