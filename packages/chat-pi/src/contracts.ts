import type {
  ChatErrorEvent,
  ChatExecutionRequest,
  ChatJsonValue,
  MaybePromise,
} from "@jeremie/chat-core";

import type { PiChatModelMetadata, PiSdkModelSelection } from "./model-resolution.js";

/** Opaque native Pi event for operator observation and reviewed portable projection. */
export type PiRuntimeEvent = {
  readonly type: string;
  readonly [key: string]: unknown;
};

export type PiChatSession = {
  readonly activeTools?: readonly string[];
  /** Safe projection of the currently effective model, when owned by the SDK factory. */
  readonly model?: PiChatModelMetadata;
  /** SDK-owned in-memory switch; never pass unchecked browser objects. */
  selectModel?(selection: PiSdkModelSelection): Promise<void>;
  subscribe(listener: (event: PiRuntimeEvent) => void): () => void;
  prompt(text: string): Promise<void>;
  abort(): Promise<void>;
  dispose(): void;
};

export type PiChatSessionFactory<Request> = (
  request: Request,
) => MaybePromise<PiChatSession>;

/** Result used by lifecycle owners to retain healthy sessions and invalidate uncertain ones. */
export type PiChatSessionOutcome = "completed" | "cancelled" | "failed";

/** A session plus the lifecycle callback that must be invoked exactly once after a run. */
export type PiChatSessionLease = {
  readonly session: PiChatSession;
  release(outcome: PiChatSessionOutcome): MaybePromise<void>;
};

/** Acquire a lifecycle-owned session lease for one request. */
export type PiChatSessionProvider<Request> = (
  request: Request,
) => MaybePromise<PiChatSessionLease>;

export type PiRuntimeEventContext<Request> = {
  request: Request;
};

/** Run the native prompt lifecycle inside an application-owned request scope. */
export type PiRequestScope<Request> = <T>(
  request: Request,
  action: () => MaybePromise<T>,
) => MaybePromise<T>;

export type PiToolEventContext<Request> = PiRuntimeEventContext<Request> & {
  toolCallId: string;
  toolName: string;
};

export type PiChatExecutorOptions<Request> = {
  createSession: PiChatSessionFactory<Request>;
  buildPrompt: (request: Request) => MaybePromise<string>;
  /** Operator-only observation. Native events are never forwarded to clients automatically. */
  onRuntimeEvent?: (
    event: PiRuntimeEvent,
    context: PiRuntimeEventContext<Request>,
  ) => void;
  onObserverError?: (error: unknown) => void;
  /** Optional request-local scope for AsyncLocalStorage, tracing, or tenant context. */
  runInRequestScope?: PiRequestScope<Request>;
  /** Select explicitly reviewed, user-visible tool input. Omit to expose no input. */
  selectToolInput?: (
    input: unknown,
    context: PiToolEventContext<Request>,
  ) => ChatJsonValue | undefined;
  /** Select explicitly reviewed, user-visible partial tool output. */
  selectToolUpdate?: (
    update: unknown,
    context: PiToolEventContext<Request>,
  ) => ChatJsonValue | undefined;
  /** Select explicitly reviewed, user-visible final tool output. */
  selectToolOutput?: (
    output: unknown,
    context: PiToolEventContext<Request>,
  ) => ChatJsonValue | undefined;
  /** Convert internal failures to a sanitized terminal client event. */
  mapError?: (error: unknown, request: Request) => ChatErrorEvent;
};

/** Lower-level executor options for consumers that own session acquisition and release. */
export type PiLeasedChatExecutorOptions<Request> = Omit<
  PiChatExecutorOptions<Request>,
  "createSession"
> & {
  acquireSession: PiChatSessionProvider<Request>;
};

export type PiSdkChatRequest<Actor, Resource, Message> = ChatExecutionRequest<
  Actor,
  Resource,
  Message
>;

export type PiSdkSessionOptions<Request = unknown> = {
  cwd: string;
  agentDir: string;
  /** Exact active tool allowlist. An empty list produces a model-only session. */
  allowedTools: readonly string[];
  additionalExtensionPaths?: readonly string[];
  additionalSkillPaths?: readonly string[];
  additionalPromptTemplatePaths?: readonly string[];
  /** Trusted server resolver; omission preserves legacy settings-based selection. */
  resolveModel?: (request: Request) => MaybePromise<PiSdkModelSelection>;
  /** Effective metadata only, after native Pi identity/thinking verification. */
  onModelResolved?: (model: PiChatModelMetadata, request: Request) => void;
};

export type PiSdkChatExecutorOptions<Request> = Omit<
  PiChatExecutorOptions<Request>,
  "createSession"
> & PiSdkSessionOptions<Request>;
