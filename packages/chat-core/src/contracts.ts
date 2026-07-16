import type { StandardJSONSchemaV1, StandardSchemaV1 } from "@standard-schema/spec";

export type MaybePromise<T> = T | Promise<T>;

/** Minimal validation contract implemented by Zod and other schema libraries. */
export type ChatSchema<T> = {
  parse(value: unknown): T;
};

/** Portable tool schema contract understood by model adapters such as AI SDK. */
export type ChatToolSchema<T> = StandardSchemaV1<unknown, T> &
  StandardJSONSchemaV1<unknown, T>;

export type ChatToolExecutionContext<Actor, Resource, Context> = {
  actor: Actor;
  resource: Resource;
  context: Context;
};

export type ChatToolDefinition<
  Input,
  Output,
  Actor,
  Resource,
  Context,
> = {
  description: string;
  inputSchema: ChatToolSchema<Input>;
  execute?: (
    input: Input,
    context: ChatToolExecutionContext<Actor, Resource, Context>,
  ) => MaybePromise<Output>;
};

export type ChatToolSet<Actor, Resource, Context> = Record<
  string,
  ChatToolDefinition<any, any, Actor, Resource, Context>
>;

export type ChatPlugin<Actor, Resource, Context, Message> = {
  name: string;
  buildSystemPrompt?: (context: Context) => MaybePromise<string | undefined>;
  beforePrepare?: (input: {
    actor: Actor;
    resource: Resource;
    context: Context;
    messages: Message[];
  }) => MaybePromise<void>;
};

export type ChatDomainAdapter<
  Actor,
  Resource,
  Context,
  Message,
  Tools extends ChatToolSet<Actor, Resource, Context>,
> = {
  id: string;
  contextSchema: ChatSchema<Context>;
  buildSystemPrompt: (context: Context) => MaybePromise<string>;
  tools: Tools;
  plugins?: ChatPlugin<Actor, Resource, Context, Message>[];
};

/**
 * Application-owned security and data boundary.
 * Implementations authenticate the actor, authorize the resource, and load
 * canonical domain data before the model sees any context.
 */
export type ChatBridge<Actor, Resource> = {
  loadContext(input: { actor: Actor; resource: Resource }): MaybePromise<unknown>;
};

export type ChatRuntime<
  Actor,
  Resource,
  Context,
  Message,
  Tools extends ChatToolSet<Actor, Resource, Context>,
> = {
  adapter: ChatDomainAdapter<Actor, Resource, Context, Message, Tools>;
  bridge: ChatBridge<Actor, Resource>;
};

export type PrepareChatRequest<Actor, Resource, Message> = {
  actor: Actor;
  resource: Resource;
  messages: Message[];
};

export type PreparedChatRequest<
  Actor,
  Resource,
  Context,
  Message,
  Tools extends ChatToolSet<Actor, Resource, Context>,
> = {
  actor: Actor;
  resource: Resource;
  context: Context;
  messages: Message[];
  systemPrompt: string;
  tools: Tools;
};

export function defineChatAdapter<
  Actor,
  Resource,
  Context,
  Message,
  Tools extends ChatToolSet<Actor, Resource, Context>,
>(adapter: ChatDomainAdapter<Actor, Resource, Context, Message, Tools>) {
  return adapter;
}

export function defineChatPlugin<Actor, Resource, Context, Message>(
  plugin: ChatPlugin<Actor, Resource, Context, Message>,
) {
  return plugin;
}

export function defineChatRuntime<
  Actor,
  Resource,
  Context,
  Message,
  Tools extends ChatToolSet<Actor, Resource, Context>,
>(runtime: ChatRuntime<Actor, Resource, Context, Message, Tools>) {
  return runtime;
}
