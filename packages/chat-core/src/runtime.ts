import type {
  ChatRuntime,
  ChatToolSet,
  DeepReadonly,
  PrepareChatRequest,
  PreparedChatRequest,
} from "./contracts.js";
import {
  ChatContextValidationError,
  DuplicateChatPluginError,
} from "./errors.js";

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
  const plugins = runtime.adapter.plugins ?? [];
  const pluginNames = new Set<string>();
  for (const plugin of plugins) {
    if (pluginNames.has(plugin.name)) throw new DuplicateChatPluginError(plugin.name);
    pluginNames.add(plugin.name);
  }

  const metadata = request.metadata ?? {};
  const rawContext = await runtime.bridge.loadContext({
    actor: request.actor,
    resource: request.resource,
    abortSignal: request.abortSignal,
    metadata,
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

  const readonlyContext = context as DeepReadonly<Context>;
  for (const plugin of plugins) {
    await plugin.beforePrepare?.({
      actor: request.actor as DeepReadonly<Actor>,
      resource: request.resource as DeepReadonly<Resource>,
      context: readonlyContext,
      messages: request.messages as readonly DeepReadonly<Message>[],
      abortSignal: request.abortSignal,
      metadata,
    });
  }

  const promptSections = [await runtime.adapter.buildSystemPrompt(context)];
  for (const plugin of plugins) {
    const prompt = await plugin.buildSystemPrompt?.(readonlyContext);
    if (prompt?.trim()) promptSections.push(prompt.trim());
  }

  return {
    ...request,
    context,
    systemPrompt: promptSections.filter(Boolean).join("\n\n"),
    tools: runtime.adapter.tools,
    abortSignal: request.abortSignal,
    metadata,
  };
}
