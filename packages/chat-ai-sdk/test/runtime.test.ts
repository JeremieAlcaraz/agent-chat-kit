import assert from "node:assert/strict";
import test from "node:test";
import type { ChatToolSet, PreparedChatRequest } from "@jeremie/chat-core";
import type { UIMessage } from "ai";
import { z } from "zod";
import { toAiSdkTools } from "../dist/index.js";

test("converts neutral tool definitions to AI SDK tools", async () => {
  type Actor = string;
  type Resource = { id: string };
  type Context = { name: string };
  type Tools = ChatToolSet<Actor, Resource, Context>;

  const prepared: PreparedChatRequest<Actor, Resource, Context, UIMessage, Tools> = {
    actor: "user-1",
    resource: { id: "project-1" },
    context: { name: "Apollo" },
    messages: [],
    systemPrompt: "Help with Apollo.",
    tools: {
      renameProject: {
        description: "Rename the project.",
        inputSchema: z.object({ name: z.string() }),
        execute: (input, execution) => ({ input, project: execution.context.name }),
      },
    },
  };

  const tools = toAiSdkTools(prepared);
  assert.equal(tools.renameProject.description, "Rename the project.");
  assert.ok(tools.renameProject.inputSchema);
  assert.deepEqual(
    await tools.renameProject.execute?.({ name: "Gemini" }, {} as never),
    { input: { name: "Gemini" }, project: "Apollo" },
  );
});
