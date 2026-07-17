import { openai } from "@ai-sdk/openai";
import { serve } from "@hono/node-server";
import { createHonoProjectChatApp } from "./app.js";

const port = Number(process.env.PORT ?? 3202);
const app = createHonoProjectChatApp({
  model: openai(process.env.OPENAI_MODEL ?? "gpt-4.1-mini"),
});

serve({ fetch: app.fetch, port }, ({ port: listeningPort }) => {
  console.log(`Hono chat example listening on http://localhost:${listeningPort}`);
});
