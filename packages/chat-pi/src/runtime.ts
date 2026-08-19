import type {
  ChatErrorEvent,
  ChatExecutor,
  ChatStreamEvent,
  PortableChatStreamEvent,
} from "@jeremie/chat-core";
import type {
  PiChatExecutorOptions,
  PiChatSession,
} from "./contracts.js";
import { mapPiSessionEvent } from "./event-mapper.js";

class PortableEventQueue implements AsyncIterable<PortableChatStreamEvent> {
  private readonly buffered: PortableChatStreamEvent[] = [];
  private readonly waiters: Array<() => void> = [];
  private terminal = false;

  push(event: PortableChatStreamEvent): void {
    if (this.terminal) return;
    this.buffered.push(event);
    if (event.type === "error" || event.type === "finish") this.terminal = true;
    this.notify();
  }

  private notify(): void {
    for (const waiter of this.waiters.splice(0)) waiter();
  }

  private async wait(): Promise<void> {
    if (this.buffered.length > 0 || this.terminal) return;
    await new Promise<void>((resolve) => this.waiters.push(resolve));
  }

  async *[Symbol.asyncIterator](): AsyncIterator<PortableChatStreamEvent> {
    while (true) {
      await this.wait();
      const event = this.buffered.shift();
      if (event) yield event;
      if (this.terminal && this.buffered.length === 0) return;
    }
  }
}

function defaultError(): ChatErrorEvent {
  return {
    type: "error",
    code: "pi_execution_failed",
    message: "The assistant request failed.",
    retryable: false,
  };
}

function safeError<Request>(
  error: unknown,
  request: Request,
  options: PiChatExecutorOptions<Request>,
): ChatErrorEvent {
  if (!options.mapError) return defaultError();
  try {
    const mapped = options.mapError(error, request);
    if (
      mapped.type !== "error"
      || !mapped.code
      || !mapped.message
      || typeof mapped.retryable !== "boolean"
    ) {
      throw new TypeError("Pi error mapper returned an invalid error event.");
    }
    return mapped;
  } catch (mappingError) {
    try {
      options.onObserverError?.(mappingError);
    } catch {
      // Error reporting must not replace the safe terminal fallback.
    }
    return defaultError();
  }
}

function observeRuntimeEvent<Request>(
  event: Parameters<PiChatSession["subscribe"]>[0] extends (event: infer Event) => void
    ? Event
    : never,
  request: Request,
  options: PiChatExecutorOptions<Request>,
): void {
  if (!options.onRuntimeEvent) return;
  try {
    options.onRuntimeEvent(event, { request });
  } catch (error) {
    try {
      options.onObserverError?.(error);
    } catch {
      // Operator-only observation cannot interrupt execution.
    }
  }
}

/** Create a runtime-neutral executor around an injectable Pi session factory. */
export function createPiChatExecutor<Request>(
  options: PiChatExecutorOptions<Request>,
): ChatExecutor<Request> {
  return {
    async *execute(request): AsyncIterable<ChatStreamEvent> {
      const signal = (request as { abortSignal?: AbortSignal }).abortSignal;
      if (signal?.aborted) {
        yield { type: "finish", cancelled: true, reason: "client-abort" };
        return;
      }

      let prompt: string;
      let session: PiChatSession | undefined;
      try {
        prompt = await options.buildPrompt(request);
        if (typeof prompt !== "string" || !prompt.trim()) {
          throw new TypeError("Pi chat prompts must be non-empty strings.");
        }
        signal?.throwIfAborted();
        session = await options.createSession(request);
        signal?.throwIfAborted();
      } catch (error) {
        session?.dispose();
        if (signal?.aborted) {
          yield { type: "finish", cancelled: true, reason: "client-abort" };
        } else {
          yield safeError(error, request, options);
        }
        return;
      }

      const activeSession = session;
      const queue = new PortableEventQueue();
      let promptSettled = false;
      let abortRequested = false;
      let abortTask: Promise<void> | undefined;
      const requestAbort = () => {
        if (abortRequested) return;
        abortRequested = true;
        queue.push({ type: "finish", cancelled: true, reason: "client-abort" });
        abortTask = activeSession.abort().catch((error) => {
          try {
            options.onObserverError?.(error);
          } catch {
            // Abort diagnostics remain operator-only.
          }
        });
      };
      let unsubscribe = () => {};
      try {
        unsubscribe = activeSession.subscribe((event) => {
          observeRuntimeEvent(event, request, options);
          const mapped = mapPiSessionEvent(event, request, options);
          if (mapped) queue.push(mapped);
        });
      } catch (error) {
        activeSession.dispose();
        yield safeError(error, request, options);
        return;
      }
      signal?.addEventListener("abort", requestAbort, { once: true });

      let promptTask: Promise<void>;
      try {
        promptTask = activeSession.prompt(prompt).then(
          () => {
            promptSettled = true;
            queue.push({
              type: "finish",
              cancelled: abortRequested || Boolean(signal?.aborted),
              ...(abortRequested || signal?.aborted ? { reason: "client-abort" } : {}),
            });
          },
          (error) => {
            promptSettled = true;
            if (abortRequested || signal?.aborted) {
              queue.push({ type: "finish", cancelled: true, reason: "client-abort" });
            } else {
              queue.push(safeError(error, request, options));
            }
          },
        );
      } catch (error) {
        promptSettled = true;
        queue.push(safeError(error, request, options));
        promptTask = Promise.resolve();
      }

      try {
        for await (const event of queue) yield event;
      } finally {
        signal?.removeEventListener("abort", requestAbort);
        try {
          unsubscribe();
        } catch (error) {
          try {
            options.onObserverError?.(error);
          } catch {
            // Cleanup observation cannot replace the run result.
          }
        }
        if (!promptSettled) requestAbort();
        await abortTask;
        await promptTask;
        activeSession.dispose();
      }
    },
  };
}
