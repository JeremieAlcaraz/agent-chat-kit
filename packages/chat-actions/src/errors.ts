import { ChatCoreError } from "@jeremie/chat-core";

export type ChatActionErrorCode =
  | "invalid_input"
  | "invalid_output"
  | "execution_failed"
  | "cancelled";

const messages: Record<ChatActionErrorCode, string> = {
  invalid_input: "Invalid action input.",
  invalid_output: "Invalid action result. The operation may already have completed; check its status before retrying.",
  execution_failed: "The action failed. Check its status before retrying.",
  cancelled: "The action was cancelled. An operation already started may still have completed.",
};

/** Safe public failure: never includes schema issues, records, or driver errors. */
export class ChatActionError extends ChatCoreError {
  readonly code: ChatActionErrorCode;

  constructor(code: ChatActionErrorCode) {
    super(messages[code]);
    this.code = code;
  }
}
