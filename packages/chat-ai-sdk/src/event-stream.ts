import type {
  ChatActivityEvent,
  ChatErrorEvent,
  ChatEventStream,
  ChatFinishEvent,
  ChatToolEndEvent,
  ChatToolStartEvent,
  ChatToolUpdateEvent,
} from "@jeremie/chat-core";
import {
  createUIMessageStream,
  createUIMessageStreamResponse,
  type FinishReason,
  type UIMessage,
  type UIMessageChunk,
  type UIMessageStreamWriter,
} from "ai";

/** Reconciled, persistent activity payload exposed to AI SDK UI consumers. */
export type AiSdkChatActivityData = Omit<ChatActivityEvent, "type">;

/** Sanitized, persistent error payload exposed to AI SDK UI consumers. */
export type AiSdkChatErrorData = Omit<ChatErrorEvent, "type">;

/** Persistent data parts added by the portable AI SDK edge encoder. */
export type AiSdkChatDataTypes = {
  "chat-activity": AiSdkChatActivityData;
  "chat-error": AiSdkChatErrorData;
};

/** UI message reconstructed from portable chat events. */
export type AiSdkChatEventUIMessage = UIMessage<unknown, AiSdkChatDataTypes>;

/** Inputs and operator-only diagnostics for the portable event encoder. */
export type AiSdkChatEventStreamOptions = {
  events: ChatEventStream;
  /** Operator-only diagnostics for encoder or source failures. */
  onError?: (error: unknown) => void;
  /** Injectable for deterministic message IDs in tests or persistence layers. */
  generateId?: () => string;
};

/** Portable event encoder options plus standard Web response initialization. */
export type AiSdkChatEventResponseOptions = AiSdkChatEventStreamOptions & {
  responseInit?: ResponseInit;
};

const SAFE_STREAM_ERROR = "The assistant stream failed.";
const SAFE_TOOL_ERROR = "Tool execution failed.";

function observeError(callback: ((error: unknown) => void) | undefined, error: unknown): void {
  if (!callback) return;
  try {
    callback(error);
  } catch {
    // Operator diagnostics cannot change or expose the client stream.
  }
}

function toFinishReason(reason: string | undefined): FinishReason {
  switch (reason) {
    case "stop":
    case "length":
    case "content-filter":
    case "tool-calls":
    case "error":
    case "other":
      return reason;
    default:
      return reason === undefined ? "stop" : "other";
  }
}

function toolErrorText(event: ChatToolEndEvent): string {
  return typeof event.output === "string" && event.output.trim()
    ? event.output
    : SAFE_TOOL_ERROR;
}

class PortableEventEncoder {
  private activeTextId: string | undefined;
  private textSequence = 0;
  private readonly activeTools = new Map<string, string>();

  constructor(private readonly writer: UIMessageStreamWriter<AiSdkChatEventUIMessage>) {}

  private closeText(): void {
    if (!this.activeTextId) return;
    this.writer.write({ type: "text-end", id: this.activeTextId });
    this.activeTextId = undefined;
  }

  writeText(delta: string): void {
    if (!this.activeTextId) {
      this.textSequence += 1;
      this.activeTextId = `text-${this.textSequence}`;
      this.writer.write({ type: "text-start", id: this.activeTextId });
    }
    this.writer.write({ type: "text-delta", id: this.activeTextId, delta });
  }

  writeActivity(event: ChatActivityEvent): void {
    this.closeText();
    const { type: _type, ...data } = event;
    this.writer.write({
      type: "data-chat-activity",
      id: event.activityId,
      data,
    });
  }

  writeToolStart(event: ChatToolStartEvent): void {
    this.closeText();
    if (this.activeTools.has(event.toolCallId)) {
      throw new TypeError(`Duplicate portable tool call: ${event.toolCallId}`);
    }
    this.activeTools.set(event.toolCallId, event.toolName);
    if (event.input === undefined) {
      this.writer.write({
        type: "tool-input-start",
        toolCallId: event.toolCallId,
        toolName: event.toolName,
        dynamic: true,
        providerExecuted: true,
      });
      return;
    }
    this.writer.write({
      type: "tool-input-available",
      toolCallId: event.toolCallId,
      toolName: event.toolName,
      input: event.input,
      dynamic: true,
      providerExecuted: true,
    });
  }

  writeToolUpdate(event: ChatToolUpdateEvent): void {
    this.closeText();
    this.assertActiveTool(event.toolCallId, event.toolName);
    if (event.update === undefined) return;
    this.writer.write({
      type: "tool-output-available",
      toolCallId: event.toolCallId,
      output: event.update,
      dynamic: true,
      providerExecuted: true,
      preliminary: true,
    });
  }

  writeToolEnd(event: ChatToolEndEvent): void {
    this.closeText();
    this.assertActiveTool(event.toolCallId, event.toolName);
    if (event.isError) {
      this.writer.write({
        type: "tool-output-error",
        toolCallId: event.toolCallId,
        errorText: toolErrorText(event),
        dynamic: true,
        providerExecuted: true,
      });
    } else {
      this.writer.write({
        type: "tool-output-available",
        toolCallId: event.toolCallId,
        output: event.output ?? null,
        dynamic: true,
        providerExecuted: true,
        preliminary: false,
      });
    }
    this.activeTools.delete(event.toolCallId);
  }

  writeError(event: ChatErrorEvent): void {
    this.closeText();
    const { type: _type, ...data } = event;
    this.writer.write({ type: "data-chat-error", id: "chat-error", data });
    this.writer.write({ type: "error", errorText: event.message });
  }

  writeFinish(event: ChatFinishEvent): void {
    this.closeText();
    if (event.cancelled) {
      this.writer.write({ type: "abort", ...(event.reason ? { reason: event.reason } : {}) });
      return;
    }
    if (this.activeTools.size > 0) {
      throw new TypeError("Portable chat stream finished with active tool calls.");
    }
    this.writer.write({ type: "finish", finishReason: toFinishReason(event.reason) });
  }

  closeForFailure(): void {
    this.closeText();
  }

  private assertActiveTool(toolCallId: string, toolName: string): void {
    const activeToolName = this.activeTools.get(toolCallId);
    if (!activeToolName) {
      throw new TypeError(`Portable tool event has no matching start: ${toolCallId}`);
    }
    if (activeToolName !== toolName) {
      throw new TypeError(`Portable tool event name changed for call: ${toolCallId}`);
    }
  }
}

/** Encode portable runtime events as an official AI SDK UI message stream without invoking a model. */
export function createAiSdkChatEventStream(
  options: AiSdkChatEventStreamOptions,
): ReadableStream<UIMessageChunk> {
  return createUIMessageStream<AiSdkChatEventUIMessage>({
    generateId: options.generateId,
    onError(error) {
      observeError(options.onError, error);
      return SAFE_STREAM_ERROR;
    },
    async execute({ writer }) {
      writer.write({ type: "start" });
      const encoder = new PortableEventEncoder(writer);
      let terminal = false;
      try {
        for await (const event of options.events) {
          switch (event.type) {
            case "text-delta":
              encoder.writeText(event.delta);
              break;
            case "activity":
              encoder.writeActivity(event);
              break;
            case "tool-start":
              encoder.writeToolStart(event);
              break;
            case "tool-update":
              encoder.writeToolUpdate(event);
              break;
            case "tool-end":
              encoder.writeToolEnd(event);
              break;
            case "error":
              encoder.writeError(event);
              terminal = true;
              return;
            case "finish":
              encoder.writeFinish(event);
              terminal = true;
              return;
            default: {
              const unsupported = event as { type?: unknown };
              throw new TypeError(`Unsupported chat stream event: ${String(unsupported.type)}`);
            }
          }
        }
      } finally {
        if (!terminal) encoder.closeForFailure();
      }
      throw new TypeError("Portable chat stream ended without a terminal event.");
    },
  });
}

/** Encode portable runtime events directly as an AI SDK SSE response. */
export function createAiSdkChatEventResponse(
  options: AiSdkChatEventResponseOptions,
): Response {
  const { responseInit, ...streamOptions } = options;
  return createUIMessageStreamResponse({
    ...responseInit,
    stream: createAiSdkChatEventStream(streamOptions),
  });
}
