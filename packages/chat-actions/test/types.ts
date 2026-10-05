import { z } from "zod";
import {
  defineChatAction,
  executeChatAction,
  toChatTool,
  type ChatActionContext,
} from "../dist/index.js";

type Context = ChatActionContext<{ id: string }, { id: string }, { name: string }>;
const action = defineChatAction({
  id: "lookup", version: 1, description: "Look up a record.", kind: "read",
  inputSchema: z.object({ query: z.string(), limit: z.number().default(10) }),
  outputSchema: z.object({ count: z.number() }),
  authorize(input, context: Context) {
    const query: string = input.query;
    const limit: number = input.limit;
    if (false) {
      // @ts-expect-error authorizer receives parsed, typed input
      input.nonexistent;
      // @ts-expect-error trusted context is readonly
      context.actor.id = "forged";
    }
    return Boolean(query && limit && context.actor.id);
  },
  execute(input, context: Context) {
    const name: string = context.context.name;
    return { count: input.limit + name.length };
  },
});

const context: Context = {
  actor: { id: "alice" }, resource: { id: "project" }, context: { name: "Pilot" },
  operationId: "request-1", metadata: {},
};
const result: Promise<{ count: number }> = executeChatAction(action, { query: "hello" }, context);
void result;
const tool = toChatTool(action);
if (false) {
  // @ts-expect-error inferred output is not a string
  const wrong: Promise<string> = executeChatAction(action, {}, context);
  // @ts-expect-error tool input is inferred from the action schema
  tool.execute!({ query: 123, limit: 1 }, {
    actor: context.actor, resource: context.resource, context: context.context,
    toolCallId: "tool-1", metadata: {},
  });
  // @ts-expect-error server context needs the typed actor
  executeChatAction(action, {}, { ...context, actor: { id: 123 } });
  defineChatAction({
    ...action,
    // @ts-expect-error handler output must match the inferred output schema
    execute: () => ({ count: "wrong" }),
  });
  void wrong;
}
