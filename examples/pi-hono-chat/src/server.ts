import { serve } from "@hono/node-server";
import { resolve } from "node:path";
import { createPiHonoPiApp } from "./app.js";

const app = createPiHonoPiApp({
  cwd: resolve(process.env.PI_EXAMPLE_CWD ?? process.cwd()),
  agentDir: resolve(process.env.PI_AGENT_DIR ?? ".pi-agent"),
});

const port = Number(process.env.PORT ?? 3204);
serve({ fetch: app.fetch, port }, ({ port: listeningPort }) => {
  console.log(`Pi/Hono chat example listening on http://localhost:${listeningPort}`);
});
