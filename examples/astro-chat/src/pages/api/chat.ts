import { openai } from "@ai-sdk/openai";
import type { APIRoute } from "astro";
import { createAstroProjectChatHandler } from "../../chat/runtime.js";

export const prerender = false;

const handler = createAstroProjectChatHandler({
  model: openai(process.env.OPENAI_MODEL ?? "gpt-4.1-mini"),
});

export const POST = (({ request }) => handler(request)) satisfies APIRoute;
