import {
  prepareChatRequest,
  type ChatRuntime,
  type ChatToolDefinition,
  type ChatToolSet,
  type PrepareChatRequest,
  type PreparedChatRequest,
} from "@jeremie/chat-core";
import type { ToolSet } from "@ai-sdk/provider-utils";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  tool,
  toUIMessageStream,
  type LanguageModel,
  type UIMessage,
} from "ai";

export type AiSdkChatOptions<
  Actor,
  Resource,
  Context,
  Tools extends ChatToolSet<Actor, Resource, Context>,
> = {
  runtime: ChatRuntime<Actor, Resource, Context, UIMessage, Tools>;
  request: PrepareChatRequest<Actor, Resource, UIMessage>;
  model: LanguageModel;
  maxSteps?: number;
};

function toAiSdkTool<Input, Output, Actor, Resource, Context>(
  definition: ChatToolDefinition<Input, Output, Actor, Resource, Context>,
  prepared: Pick<
    PreparedChatRequest<Actor, Resource, Context, UIMessage, ChatToolSet<Actor, Resource, Context>>,
    "actor" | "resource" | "context"
  >,
) {
  const base = {
    description: definition.description,
    inputSchema: definition.inputSchema,
  };

  const execute = definition.execute;
  const aiSdkDefinition = execute
    ? {
        ...base,
        execute: async (input: Input) => execute(input, {
          actor: prepared.actor,
          resource: prepared.resource,
          context: prepared.context,
        }),
      }
    : base;

  // AI SDK's conditional tool overload cannot retain arbitrary package-level
  // output generics. The public core contract remains typed; only this provider
  // translation boundary is widened.
  return tool(aiSdkDefinition as any) as ToolSet[string];
}

export function toAiSdkTools<
  Actor,
  Resource,
  Context,
  Tools extends ChatToolSet<Actor, Resource, Context>,
>(
  prepared: PreparedChatRequest<Actor, Resource, Context, UIMessage, Tools>,
): ToolSet {
  return Object.fromEntries(
    Object.entries(prepared.tools).map(([name, definition]) => [
      name,
      toAiSdkTool(definition, prepared),
    ]),
  ) as ToolSet;
}

async function streamChatWithAiSdk<
  Actor,
  Resource,
  Context,
  Tools extends ChatToolSet<Actor, Resource, Context>,
>({
  runtime,
  request,
  model,
  maxSteps = 3,
}: AiSdkChatOptions<Actor, Resource, Context, Tools>) {
  const prepared = await prepareChatRequest(runtime, request);
  const tools = toAiSdkTools(prepared);

  return streamText({
    model,
    system: prepared.systemPrompt,
    messages: await convertToModelMessages(prepared.messages, { tools }),
    stopWhen: isStepCount(maxSteps),
    tools,
  });
}

export async function createAiSdkUIMessageResponse<
  Actor,
  Resource,
  Context,
  Tools extends ChatToolSet<Actor, Resource, Context>,
>(options: AiSdkChatOptions<Actor, Resource, Context, Tools>): Promise<Response> {
  const result = await streamChatWithAiSdk(options);
  return createUIMessageStreamResponse({
    stream: toUIMessageStream({ stream: result.stream }),
  });
}
