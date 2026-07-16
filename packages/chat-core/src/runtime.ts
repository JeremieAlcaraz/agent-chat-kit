import type {
  ChatRuntime,
  ChatToolSet,
  PrepareChatRequest,
  PreparedChatRequest,
} from "./contracts.js";
import { ChatContextValidationError } from "./errors.js";

export async function prepareChatRequest<
  Actor,
  Resource,
  Context,
  Message,
  Tools extends ChatToolSet<Actor, Resource, Context>,
>(
  runtime: ChatRuntime<Actor, Resource, Context, Message, Tools>,
  request: PrepareChatRequest<Actor, Resource, Message>,
): Promise<PreparedChatRequest<Actor, Resource, Context, Message, Tools>> {
  const rawContext = await runtime.bridge.loadContext({
    actor: request.actor,
    resource: request.resource,
  });

  let context: Context;
  try {
    context = runtime.adapter.contextSchema.parse(rawContext);
  } catch (error) {
    throw new ChatContextValidationError(
      `The ${runtime.adapter.id} bridge returned an invalid chat context.`,
      { cause: error },
    );
  }

  const plugins = runtime.adapter.plugins ?? [];
  for (const plugin of plugins) {
    await plugin.beforePrepare?.({ ...request, context });
  }

  const promptSections = [await runtime.adapter.buildSystemPrompt(context)];
  for (const plugin of plugins) {
    const prompt = await plugin.buildSystemPrompt?.(context);
    if (prompt?.trim()) promptSections.push(prompt.trim());
  }

  return {
    ...request,
    context,
    systemPrompt: promptSections.filter(Boolean).join("\n\n"),
    tools: runtime.adapter.tools,
  };
}
