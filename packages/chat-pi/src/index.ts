export * from "./contracts.js";
export * from "./event-mapper.js";
export * from "./runtime.js";
export * from "./sdk-session.js";
export * from "./model-catalog.js";
export * from "./model-resolution.js";
export * from "./session-lifecycle.js";
export * from "./session-store.js";

import type { ChatExecutor } from "@jeremie/chat-core";
import type { PiSdkChatExecutorOptions } from "./contracts.js";
import { CloverModelError } from "./model-catalog.js";
import { createPiChatExecutor } from "./runtime.js";
import { createPiSdkSessionFactory } from "./sdk-session.js";

/** Compose the standard Pi SDK session factory with the neutral chat executor. */
export function createPiSdkChatExecutor<Request>(
  options: PiSdkChatExecutorOptions<Request>,
): ChatExecutor<Request> {
  return createPiChatExecutor({
    createSession: createPiSdkSessionFactory(options),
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
