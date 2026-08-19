import type {
  ChatJsonValue,
  PortableChatStreamEvent,
} from "@jeremie/chat-core";
import type {
  PiChatExecutorOptions,
  PiRuntimeEvent,
  PiToolEventContext,
} from "./contracts.js";

export type PiEventMappingOptions<Request> = Pick<
  PiChatExecutorOptions<Request>,
  | "selectToolInput"
  | "selectToolUpdate"
  | "selectToolOutput"
  | "onObserverError"
>;

const MAX_JSON_DEPTH = 32;
const MAX_JSON_NODES = 10_000;

function reportObserverError(
  callback: ((error: unknown) => void) | undefined,
  error: unknown,
): void {
  if (!callback) return;
  try {
    callback(error);
  } catch {
    // Operator observation must never interrupt an agent run.
  }
}

function selectedJson<Request>(
  selector: ((value: unknown, context: PiToolEventContext<Request>) => ChatJsonValue | undefined) | undefined,
  value: unknown,
  context: PiToolEventContext<Request>,
  onObserverError: ((error: unknown) => void) | undefined,
): ChatJsonValue | undefined {
  if (!selector) return undefined;
  try {
    const selected = selector(value, context);
    if (selected === undefined) return undefined;
    if (!isChatJsonValue(selected)) {
      throw new TypeError("A Pi tool event selector returned a non-JSON-safe value.");
    }
    return selected;
  } catch (error) {
    reportObserverError(onObserverError, error);
    return undefined;
  }
}

/** Validate that a reviewed tool payload can cross a portable transport boundary. */
export function isChatJsonValue(value: unknown): value is ChatJsonValue {
  const seen = new Set<object>();
  let nodes = 0;

  function visit(candidate: unknown, depth: number): candidate is ChatJsonValue {
    nodes += 1;
    if (nodes > MAX_JSON_NODES || depth > MAX_JSON_DEPTH) return false;
    if (candidate === null || typeof candidate === "string" || typeof candidate === "boolean") {
      return true;
    }
    if (typeof candidate === "number") return Number.isFinite(candidate);
    if (typeof candidate !== "object") return false;
    if (seen.has(candidate)) return false;
    seen.add(candidate);
    const valid = Array.isArray(candidate)
      ? candidate.every((item) => visit(item, depth + 1))
      : (Object.getPrototypeOf(candidate) === Object.prototype
          || Object.getPrototypeOf(candidate) === null)
        && Object.values(candidate).every((item) => visit(item, depth + 1));
    seen.delete(candidate);
    return valid;
  }

  return visit(value, 0);
}

/** Map only reviewed portable semantics; every native event remains available to onRuntimeEvent. */
export function mapPiSessionEvent<Request>(
  event: PiRuntimeEvent,
  request: Request,
  options: PiEventMappingOptions<Request> = {},
): PortableChatStreamEvent | undefined {
  const messageUpdate = event as {
    assistantMessageEvent?: { type?: unknown; delta?: unknown };
  };
  if (
    event.type === "message_update"
    && messageUpdate.assistantMessageEvent?.type === "text_delta"
    && typeof messageUpdate.assistantMessageEvent.delta === "string"
  ) {
    return { type: "text-delta", delta: messageUpdate.assistantMessageEvent.delta };
  }

  const toolEvent = event as {
    toolCallId?: unknown;
    toolName?: unknown;
    args?: unknown;
    partialResult?: unknown;
    result?: unknown;
    isError?: unknown;
  };
  if (
    event.type === "tool_execution_start"
    && typeof toolEvent.toolCallId === "string"
    && typeof toolEvent.toolName === "string"
  ) {
    const context = {
      request,
      toolCallId: toolEvent.toolCallId,
      toolName: toolEvent.toolName,
    };
    const input = selectedJson(
      options.selectToolInput,
      toolEvent.args,
      context,
      options.onObserverError,
    );
    return {
      type: "tool-start",
      toolCallId: toolEvent.toolCallId,
      toolName: toolEvent.toolName,
      ...(input === undefined ? {} : { input }),
    };
  }

  if (
    event.type === "tool_execution_update"
    && typeof toolEvent.toolCallId === "string"
    && typeof toolEvent.toolName === "string"
  ) {
    const context = {
      request,
      toolCallId: toolEvent.toolCallId,
      toolName: toolEvent.toolName,
    };
    const update = selectedJson(
      options.selectToolUpdate,
      toolEvent.partialResult,
      context,
      options.onObserverError,
    );
    return {
      type: "tool-update",
      toolCallId: toolEvent.toolCallId,
      toolName: toolEvent.toolName,
      ...(update === undefined ? {} : { update }),
    };
  }

  if (
    event.type === "tool_execution_end"
    && typeof toolEvent.toolCallId === "string"
    && typeof toolEvent.toolName === "string"
    && typeof toolEvent.isError === "boolean"
  ) {
    const context = {
      request,
      toolCallId: toolEvent.toolCallId,
      toolName: toolEvent.toolName,
    };
    const output = selectedJson(
      options.selectToolOutput,
      toolEvent.result,
      context,
      options.onObserverError,
    );
    return {
      type: "tool-end",
      toolCallId: toolEvent.toolCallId,
      toolName: toolEvent.toolName,
      isError: toolEvent.isError,
      ...(output === undefined ? {} : { output }),
    };
  }

  if (event.type === "auto_retry_start") {
    return {
      type: "activity",
      activityId: "pi:auto-retry",
      name: "model-retry",
      status: "running",
    };
  }

  if (event.type === "auto_retry_end" && typeof event.success === "boolean") {
    return {
      type: "activity",
      activityId: "pi:auto-retry",
      name: "model-retry",
      status: event.success ? "completed" : "failed",
    };
  }

  return undefined;
}
