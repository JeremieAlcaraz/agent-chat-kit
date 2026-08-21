import type {
  ChatErrorEvent,
  ChatExecutor,
  ChatStreamEvent,
  PortableChatStreamEvent,
} from "@jeremie/chat-core";
import type {
  PiChatExecutorOptions,
  PiChatSession,
  PiChatSessionLease,
  PiChatSessionOutcome,
  PiLeasedChatExecutorOptions,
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

function reportObserverError(
  callback: ((error: unknown) => void) | undefined,
  error: unknown,
): void {
  try {
    callback?.(error);
  } catch {
    // Operator-only diagnostics cannot change execution behavior.
  }
}

function safeError<Request>(
  error: unknown,
  request: Request,
  options: Omit<PiChatExecutorOptions<Request>, "createSession">,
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
    reportObserverError(options.onObserverError, mappingError);
    return defaultError();
  }
}

function observeRuntimeEvent<Request>(
  event: Parameters<PiChatSession["subscribe"]>[0] extends (event: infer Event) => void
    ? Event
    : never,
  request: Request,
  options: Omit<PiChatExecutorOptions<Request>, "createSession">,
): void {
  if (!options.onRuntimeEvent) return;
  try {
    options.onRuntimeEvent(event, { request });
  } catch (error) {
    reportObserverError(options.onObserverError, error);
  }
}

function assertLease(value: PiChatSessionLease): PiChatSessionLease {
  if (
    !value
    || typeof value !== "object"
    || !value.session
    || typeof value.release !== "function"
  ) {
    throw new TypeError("Pi session provider returned an invalid lease.");
  }
  return value;
}

async function releaseLease<Request>(
  lease: PiChatSessionLease,
  outcome: PiChatSessionOutcome,
  options: Omit<PiChatExecutorOptions<Request>, "createSession">,
): Promise<void> {
  try {
    await lease.release(outcome);
  } catch (error) {
    reportObserverError(options.onObserverError, error);
  }
}

/** Create an executor around a lifecycle-owned session provider. */
export function createPiChatExecutorWithSessionProvider<Request>(
  options: PiLeasedChatExecutorOptions<Request>,
): ChatExecutor<Request> {
  return {
    async *execute(request): AsyncIterable<ChatStreamEvent> {
      const signal = (request as { abortSignal?: AbortSignal }).abortSignal;
      if (signal?.aborted) {
        yield { type: "finish", cancelled: true, reason: "client-abort" };
        return;
      }

      let prompt: string;
      let lease: PiChatSessionLease | undefined;
      try {
        prompt = await options.buildPrompt(request);
        if (typeof prompt !== "string" || !prompt.trim()) {
          throw new TypeError("Pi chat prompts must be non-empty strings.");
        }
        signal?.throwIfAborted();
        lease = assertLease(await options.acquireSession(request));
        signal?.throwIfAborted();
      } catch (error) {
        if (lease) await releaseLease(lease, signal?.aborted ? "cancelled" : "failed", options);
        if (signal?.aborted) {
          yield { type: "finish", cancelled: true, reason: "client-abort" };
        } else {
          yield safeError(error, request, options);
        }
        return;
      }

      const activeLease = lease;
      const activeSession = activeLease.session;
      const queue = new PortableEventQueue();
      let outcome: PiChatSessionOutcome = "failed";
      let promptSettled = false;
      let abortRequested = false;
      let abortTask: Promise<void> | undefined;
      const requestAbort = () => {
        if (abortRequested) return;
        abortRequested = true;
        queue.push({ type: "finish", cancelled: true, reason: "client-abort" });
        abortTask = Promise.resolve()
          .then(() => activeSession.abort())
          .catch((error) => reportObserverError(options.onObserverError, error));
      };
      let unsubscribe = () => {};
      try {
        unsubscribe = activeSession.subscribe((event) => {
          observeRuntimeEvent(event, request, options);
          const mapped = mapPiSessionEvent(event, request, options);
          if (mapped) queue.push(mapped);
        });
      } catch (error) {
        await releaseLease(activeLease, "failed", options);
        yield safeError(error, request, options);
        return;
      }
      signal?.addEventListener("abort", requestAbort, { once: true });
      if (signal?.aborted) requestAbort();

      let promptTask: Promise<void>;
      if (abortRequested) {
        promptSettled = true;
        outcome = "cancelled";
        promptTask = Promise.resolve();
      } else {
        try {
          promptTask = Promise.resolve(
            options.runInRequestScope
              ? options.runInRequestScope(request, () => activeSession.prompt(prompt))
              : activeSession.prompt(prompt),
          ).then(
            () => {
              promptSettled = true;
              outcome = abortRequested || signal?.aborted ? "cancelled" : "completed";
              queue.push({
                type: "finish",
                cancelled: outcome === "cancelled",
                ...(outcome === "cancelled" ? { reason: "client-abort" } : {}),
              });
            },
            (error) => {
              promptSettled = true;
              outcome = abortRequested || signal?.aborted ? "cancelled" : "failed";
              if (outcome === "cancelled") {
                queue.push({ type: "finish", cancelled: true, reason: "client-abort" });
              } else {
                queue.push(safeError(error, request, options));
              }
            },
          );
        } catch (error) {
          promptSettled = true;
          outcome = "failed";
          queue.push(safeError(error, request, options));
          promptTask = Promise.resolve();
        }
      }

      try {
        for await (const event of queue) yield event;
      } finally {
        signal?.removeEventListener("abort", requestAbort);
        try {
          unsubscribe();
        } catch (error) {
          reportObserverError(options.onObserverError, error);
        }
        if (!promptSettled) requestAbort();
        await abortTask;
        await promptTask;
        await releaseLease(activeLease, outcome, options);
      }
    },
  };
}

/** Create an ephemeral executor that disposes every session after its run. */
export function createPiChatExecutor<Request>(
  options: PiChatExecutorOptions<Request>,
): ChatExecutor<Request> {
  return createPiChatExecutorWithSessionProvider({
    acquireSession: async (request) => {
      const session = await options.createSession(request);
      let released = false;
      return {
        session,
        release() {
          if (released) return;
          released = true;
          session.dispose();
        },
      };
    },
    buildPrompt: options.buildPrompt,
    onRuntimeEvent: options.onRuntimeEvent,
    onObserverError: options.onObserverError,
    runInRequestScope: options.runInRequestScope,
    selectToolInput: options.selectToolInput,
    selectToolUpdate: options.selectToolUpdate,
    selectToolOutput: options.selectToolOutput,
    mapError: options.mapError,
  });
}
