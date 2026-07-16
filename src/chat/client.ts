import { DefaultChatTransport, type ChatStatus } from "ai";

/** Shared client defaults for assistants backed by the chat runtime. */
export function createChatTransport(api: string) {
  return new DefaultChatTransport({ api });
}

export function canSendChatMessage(text: string, status: ChatStatus) {
  return Boolean(text.trim()) && status !== "streaming" && status !== "submitted";
}
