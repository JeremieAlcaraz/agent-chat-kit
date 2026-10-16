import { spawnSync } from "node:child_process";
import process from "node:process";

const packages = ["chat-core", "chat-actions", "chat-pi", "chat-ai-sdk", "chat-http", "chat-hono", "chat-client", "chat-ui"];
const executable = process.platform === "win32" ? "pnpm.cmd" : "pnpm";

for (const packageName of packages) {
  const result = spawnSync(executable, [
    "exec",
    "api-extractor",
    "run",
    "--config",
    `packages/${packageName}/api-extractor.json`,
  ], { stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

console.log("Public API reports match the committed compatibility baseline.");
