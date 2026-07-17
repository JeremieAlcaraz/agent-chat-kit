import {
  ChatMessageValidationError,
  prepareChatRequest,
  type ChatExecutionMetadata,
  type ChatRuntime,
  type ChatToolDefinition,
  type ChatToolExecutionContext,
  type ChatToolSet,
} from "@jeremie/chat-core";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  tool,
  toUIMessageStream,
  validateUIMessages,
  type LanguageModel,
  type ToolSet,
  type UIMessage,
} from "ai";

export type AiSdkChatRequest<Actor, Resource> = {
  actor: Actor;
  resource: Resource;
  /** Untrusted input validated by the provider adapter. */
  messages: unknown;
  abortSignal?: AbortSignal;
  metadata?: ChatExecutionMetadata;
};

export type AiSdkChatOptions<
  Actor,
  Resource,
  Context,
  Tools extends ChatToolSet<Actor, Resource, Context>,
> = {
  runtime: ChatRuntime<Actor, Resource, Context, UIMessage, Tools>;
  request: AiSdkChatRequest<Actor, Resource>;
  model: LanguageModel;
  maxSteps?: number;
};

type AiSdkToolExecutionOptions = {
  toolCallId: string;
  abortSignal?: AbortSignal;
};

export type AiSdkToolExecutionContext<Actor, Resource, Context> = Omit<
  ChatToolExecutionContext<Actor, Resource, Context>,
  "toolCallId"
>;

export type AiSdkToolExecutionContextProvider<Actor, Resource, Context> = () =>
  AiSdkToolExecutionContext<Actor, Resource, Context>;

function toAiSdkTool<Input, Output, Actor, Resource, Context>(
  definition: ChatToolDefinition<Input, Output, Actor, Resource, Context>,
  getExecutionContext: AiSdkToolExecutionContextProvider<Actor, Resource, Context>,
) {
  const base = {
    description: definition.description,
    inputSchema: definition.inputSchema,
    ...(definition.outputSchema ? { outputSchema: definition.outputSchema } : {}),
  };

  const execute = definition.execute;
  const aiSdkDefinition = execute
    ? {
        ...base,
        execute: async (input: Input, options: AiSdkToolExecutionOptions) => {
          const context = getExecutionContext();
          return execute(input, {
            ...context,
            abortSignal: options.abortSignal ?? context.abortSignal,
            toolCallId: options.toolCallId,
          });
        },
      }
    : base;

  // AI SDK's conditional tool overload cannot retain arbitrary package-level
  // output generics. The public core contract remains typed; only this provider
  // translation boundary is widened.
  return tool(aiSdkDefinition as any) as ToolSet[string];
}

export function toAiSdkTools<Actor, Resource, Context>(
  definitions: ChatToolSet<Actor, Resource, Context>,
  getExecutionContext: AiSdkToolExecutionContextProvider<Actor, Resource, Context>,
): ToolSet {
  return Object.fromEntries(
    Object.entries(definitions).map(([name, definition]) => [
      name,
      toAiSdkTool(definition, getExecutionContext),
    ]),
  ) as ToolSet;
}

export async function prepareAiSdkChat<
  Actor,
  Resource,
  Context,
  Tools extends ChatToolSet<Actor, Resource, Context>,
>(options: Pick<AiSdkChatOptions<Actor, Resource, Context, Tools>, "runtime" | "request">) {
  const { runtime, request } = options;
  let executionContext: AiSdkToolExecutionContext<Actor, Resource, Context> | undefined;
  const tools = toAiSdkTools(runtime.adapter.tools, () => {
    if (!executionContext) {
      throw new Error("AI SDK tool execution started before chat preparation completed.");
    }
    return executionContext;
  });

  let messages: UIMessage[];
  try {
    messages = await validateUIMessages<UIMessage>({
      messages: request.messages,
      tools: tools as any,
    });
  } catch (error) {
    throw new ChatMessageValidationError("The client supplied invalid UI messages.", {
      cause: error,
    });
  }

  const prepared = await prepareChatRequest(runtime, {
    actor: request.actor,
    resource: request.resource,
    messages,
    abortSignal: request.abortSignal,
    metadata: request.metadata,
  });
  executionContext = {
    actor: prepared.actor,
    resource: prepared.resource,
    context: prepared.context,
    abortSignal: prepared.abortSignal,
    metadata: prepared.metadata,
  };

  return { prepared, tools };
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
  const { prepared, tools } = await prepareAiSdkChat({ runtime, request });

  return streamText({
    model,
    system: prepared.systemPrompt,
    messages: await convertToModelMessages(prepared.messages, { tools }),
    abortSignal: prepared.abortSignal,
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
