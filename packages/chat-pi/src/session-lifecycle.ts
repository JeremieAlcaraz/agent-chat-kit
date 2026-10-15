import type { ChatErrorEvent, ChatExecutor, MaybePromise } from "@jeremie/chat-core";
import type {
  PiChatExecutorOptions,
  PiChatSessionFactory,
  PiChatSession,
  PiSdkSessionOptions,
} from "./contracts.js";
import { createPiChatExecutorWithSessionProvider } from "./runtime.js";
import { CloverModelError } from "./model-catalog.js";
import { createPiSdkSessionFactory } from "./sdk-session.js";
import {
  PiSessionBusyError,
  definePiSessionIdentity,
  type PiSessionIdentity,
  type PiSessionStore,
} from "./session-store.js";

/** Resolve an authenticated request to server-owned isolation keys. */
export type PiSessionIdentityResolver<Request> = (
  request: Request,
) => MaybePromise<PiSessionIdentity>;

/** Options for a session-reusing executor backed by an atomic lifecycle store. */
export type PiSessionChatExecutorOptions<Request> = PiChatExecutorOptions<Request> & {
  sessionStore: PiSessionStore;
  /** Resolve only authenticated, authorized, server-owned identity components. */
  resolveSessionIdentity: PiSessionIdentityResolver<Request>;
  /** Runs under the exclusive lease before every prompt, including reused sessions. */
  prepareSession?: (session: PiChatSession, request: Request) => MaybePromise<void>;
};

/** Standard Pi SDK session creation plus reusable lifecycle ownership. */
export type PiSdkSessionChatExecutorOptions<Request> = Omit<
  PiSessionChatExecutorOptions<Request>,
  "createSession" | "prepareSession"
> & PiSdkSessionOptions<Request>;

function defaultLifecycleError(error: unknown): ChatErrorEvent {
  if (error instanceof PiSessionBusyError) {
    return {
      type: "error",
      code: "pi_session_busy",
      message: "A response is already running for this conversation.",
      retryable: true,
    };
  }
  return {
    type: "error",
    code: "pi_execution_failed",
    message: "The assistant request failed.",
    retryable: false,
  };
}

/** Reuse healthy sessions by actor/channel/conversation while rejecting overlapping runs. */
export function createPiSessionChatExecutor<Request>(
  options: PiSessionChatExecutorOptions<Request>,
): ChatExecutor<Request> {
  const mapError = options.mapError;
  return createPiChatExecutorWithSessionProvider({
    acquireSession: async (request) => {
      const identity = definePiSessionIdentity(await options.resolveSessionIdentity(request));
      const lease = await options.sessionStore.acquire({
        identity,
        createSession: () => options.createSession(request),
      });
      try {
        await options.prepareSession?.(lease.session, request);
        return lease;
      } catch (error) {
        await lease.release("failed");
        throw error;
      }
    },
    buildPrompt: options.buildPrompt,
    onRuntimeEvent: options.onRuntimeEvent,
    onObserverError: options.onObserverError,
    runInRequestScope: options.runInRequestScope,
    selectToolInput: options.selectToolInput,
    selectToolUpdate: options.selectToolUpdate,
    selectToolOutput: options.selectToolOutput,
    mapError(error, request) {
      if (error instanceof PiSessionBusyError) return defaultLifecycleError(error);
      return mapError?.(error, request) ?? defaultLifecycleError(error);
    },
  });
}

/** Compose the Pi SDK factory with a reusable server-owned session lifecycle. */
export function createPiSdkSessionChatExecutor<Request>(
  options: PiSdkSessionChatExecutorOptions<Request>,
): ChatExecutor<Request> {
  const createSession: PiChatSessionFactory<Request> = createPiSdkSessionFactory({ ...options, onModelResolved: undefined });
  return createPiSessionChatExecutor({
    createSession,
    async prepareSession(session, request) {
      if (options.resolveModel) {
        if (!session.selectModel) throw new CloverModelError("model_selection_not_configured");
        const selected = await options.resolveModel(request);
        await session.selectModel(selected);
        if (!session.model) throw new CloverModelError("model_selection_mismatch");
        options.onModelResolved?.(session.model, request);
      }
    },
    sessionStore: options.sessionStore,
    resolveSessionIdentity: options.resolveSessionIdentity,
    buildPrompt: options.buildPrompt,
    onRuntimeEvent: options.onRuntimeEvent,
    onObserverError: options.onObserverError,
    runInRequestScope: options.runInRequestScope,
    selectToolInput: options.selectToolInput,
    selectToolUpdate: options.selectToolUpdate,
    selectToolOutput: options.selectToolOutput,
    mapError: options.mapError ?? CloverModelError.toChatError,
  });
}
