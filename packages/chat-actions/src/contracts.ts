import type {
  ChatExecutionMetadata,
  ChatToolSchema,
  DeepReadonly,
  MaybePromise,
} from "@jeremie/chat-core";

/** Trusted, server-owned context. Never build this by spreading model input. */
export type ChatActionContext<Actor, Resource, Context> = {
  readonly actor: DeepReadonly<Actor>;
  readonly resource: DeepReadonly<Resource>;
  readonly context: DeepReadonly<Context>;
  readonly operationId: string;
  readonly abortSignal?: AbortSignal;
  readonly metadata: ChatExecutionMetadata;
};

/** A single operation shared by application endpoints and chat tools. */
export type ChatAction<Input, Output, Actor, Resource, Context> = {
  readonly id: string;
  readonly version: number;
  readonly description: string;
  /** Classification only: this is NOT authorization or an approval policy. */
  readonly kind: "read" | "mutation";
  readonly inputSchema: ChatToolSchema<Input>;
  readonly outputSchema: ChatToolSchema<Output>;
  readonly authorize: (
    input: Input,
    context: ChatActionContext<Actor, Resource, Context>,
  ) => MaybePromise<boolean>;
  readonly execute: (
    input: Input,
    context: ChatActionContext<Actor, Resource, Context>,
  ) => MaybePromise<Output>;
};

/** Preserve inference without adding a registry or another execution layer. */
export function defineChatAction<Input, Output, Actor, Resource, Context>(
  action: ChatAction<Input, Output, Actor, Resource, Context>,
): ChatAction<Input, Output, Actor, Resource, Context> {
  if (!action.id.trim() || !action.description.trim()) {
    throw new TypeError("An action needs a non-empty id and description.");
  }
  if (!Number.isSafeInteger(action.version) || action.version < 1) {
    throw new TypeError("An action version must be a positive safe integer.");
  }
  return action;
}
