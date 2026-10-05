import type { ChatToolDefinition, DeepReadonly } from "@jeremie/chat-core";
import type { ChatAction } from "./contracts.js";
import { executeChatAction } from "./runtime.js";

/**
 * Thin projection; does not implement human approval. Expose only actions the
 * server permits the model to execute directly. Live mutations needing review
 * must instead expose a proposal tool (approval is a separate concern).
 */
export function toChatTool<Input, Output, Actor, Resource, Context>(
  action: ChatAction<Input, Output, Actor, Resource, Context>,
): ChatToolDefinition<Input, Output, Actor, Resource, Context> {
  return {
    description: action.description,
    inputSchema: action.inputSchema,
    outputSchema: action.outputSchema,
    execute: (input, context) => executeChatAction(action, input, {
      // A readonly view of canonical tool context; never merge model arguments.
      actor: context.actor as DeepReadonly<Actor>,
      resource: context.resource as DeepReadonly<Resource>,
      context: context.context as DeepReadonly<Context>,
      abortSignal: context.abortSignal,
      operationId: context.toolCallId,
      metadata: context.metadata,
    }),
  };
}
