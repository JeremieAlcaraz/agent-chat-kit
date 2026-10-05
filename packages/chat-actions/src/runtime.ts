import { ChatAuthorizationError } from "@jeremie/chat-core";
import type { ChatAction, ChatActionContext } from "./contracts.js";
import { ChatActionError } from "./errors.js";

function checkCancellation(signal?: AbortSignal) {
  if (signal?.aborted) throw new ChatActionError("cancelled");
}

/** Validate → authorize → execute → validate result. No retries or persistence. */
export async function executeChatAction<Input, Output, Actor, Resource, Context>(
  action: ChatAction<Input, Output, Actor, Resource, Context>,
  input: unknown,
  context: ChatActionContext<Actor, Resource, Context>,
): Promise<Output> {
  checkCancellation(context.abortSignal);
  let parsed: Input;
  try {
    const result = await action.inputSchema["~standard"].validate(input);
    if (result.issues) throw new Error("Validation failed");
    parsed = result.value;
  } catch {
    checkCancellation(context.abortSignal);
    throw new ChatActionError("invalid_input");
  }
  checkCancellation(context.abortSignal);

  let authorized: boolean;
  try {
    authorized = await action.authorize(parsed, context);
  } catch {
    checkCancellation(context.abortSignal);
    throw new ChatActionError("execution_failed");
  }
  checkCancellation(context.abortSignal);
  // Fail closed even if an untyped JavaScript caller returns a truthy value.
  if (authorized !== true) throw new ChatAuthorizationError("The action is not authorized.");

  let output: Output;
  try {
    output = await action.execute(parsed, context);
  } catch {
    checkCancellation(context.abortSignal);
    throw new ChatActionError("execution_failed");
  }
  checkCancellation(context.abortSignal);
  try {
    const result = await action.outputSchema["~standard"].validate(output);
    if (result.issues) throw new Error("Validation failed");
    checkCancellation(context.abortSignal);
    return result.value;
  } catch {
    checkCancellation(context.abortSignal);
    throw new ChatActionError("invalid_output");
  }
}
