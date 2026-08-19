import type { ChatExecutionMetadata } from "./contracts.js";

/** JSON-safe value that can cross a chat transport boundary. */
export type ChatJsonValue =
  | null
  | boolean
  | number
  | string
  | readonly ChatJsonValue[]
  | { readonly [key: string]: ChatJsonValue };

/** Input accepted by a channel-neutral chat executor. Session lookup remains application-owned. */
export type ChatExecutionRequest<Actor, Resource, Message> = {
  actor: Actor;
  resource: Resource;
  messages: readonly Message[];
  abortSignal?: AbortSignal;
  metadata?: ChatExecutionMetadata;
};

export type ChatTextDeltaEvent = {
  type: "text-delta";
  delta: string;
};

export type ChatActivityEvent = {
  type: "activity";
  activityId: string;
  name: string;
  status: "running" | "completed" | "failed";
  message?: string;
};

export type ChatToolStartEvent = {
  type: "tool-start";
  toolCallId: string;
  toolName: string;
  /** Present only when the runtime has selected JSON-safe, user-visible input. */
  input?: ChatJsonValue;
};

export type ChatToolUpdateEvent = {
  type: "tool-update";
  toolCallId: string;
  toolName: string;
  /** A JSON-safe, user-visible update rather than an unfiltered runtime result. */
  update?: ChatJsonValue;
};

export type ChatToolEndEvent = {
  type: "tool-end";
  toolCallId: string;
  toolName: string;
  isError: boolean;
  /** Present only when the runtime has selected JSON-safe, user-visible output. */
  output?: ChatJsonValue;
};

/** Sanitized terminal failure. Runtime causes and diagnostics stay on an operator-only path. */
export type ChatErrorEvent = {
  type: "error";
  code: string;
  message: string;
  retryable: boolean;
};

/** Successful or cancelled terminal event. Provider-specific stop reasons remain strings. */
export type ChatFinishEvent = {
  type: "finish";
  cancelled: boolean;
  reason?: string;
};

/** Minimal event set shared by channels. It is a projection, not a restriction on runtime events. */
export type PortableChatStreamEvent =
  | ChatTextDeltaEvent
  | ChatActivityEvent
  | ChatToolStartEvent
  | ChatToolUpdateEvent
  | ChatToolEndEvent
  | ChatErrorEvent
  | ChatFinishEvent;

/**
 * Namespaced, JSON-safe product or channel event. Runtime-native diagnostics must not use this
 * client-facing escape hatch; observe them separately and promote only reviewed payloads.
 */
export type ChatExtensionEvent<
  Type extends `${string}:${string}` = `${string}:${string}`,
  Data extends ChatJsonValue = ChatJsonValue,
> = {
  type: Type;
  data: Data;
};

/** Portable events plus an optional typed, namespaced extension union. */
export type ChatStreamEvent<
  ExtensionEvent extends ChatExtensionEvent = never,
> = PortableChatStreamEvent | ExtensionEvent;

export type ChatEventStream<
  ExtensionEvent extends ChatExtensionEvent = never,
> = AsyncIterable<ChatStreamEvent<ExtensionEvent>>;

/** Runtime-neutral execution port implemented by adapters such as Pi or AI SDK. */
export type ChatExecutor<
  Request,
  ExtensionEvent extends ChatExtensionEvent = never,
> = {
  execute(request: Request): ChatEventStream<ExtensionEvent>;
};

/** Errors and finish events terminate a portable stream; no event may follow them. */
export function isTerminalChatStreamEvent(
  event: PortableChatStreamEvent,
): event is ChatErrorEvent | ChatFinishEvent {
  return event.type === "error" || event.type === "finish";
}
