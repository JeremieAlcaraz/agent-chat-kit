"use client";

import type { ContactContext } from "./contact-context";
import { createChatTransport, canSendChatMessage } from "@/chat/client";
import { useChat } from "@ai-sdk/react";
import { lastAssistantMessageIsCompleteWithToolCalls } from "ai";
import { useCallback } from "react";

type UseContactAssistantOptions = {
  context: ContactContext;
  onAddNote: (contactId: string, note: string) => void;
};

export function useGiftAssistant({ context, onAddNote }: UseContactAssistantOptions) {
  const { messages, sendMessage, addToolOutput, status, error, stop } = useChat({
    transport: createChatTransport("/api/chat"),
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
    onToolCall({ toolCall }) {
      if (toolCall.dynamic || toolCall.toolName !== "addContactNote") return;

      const input = toolCall.input as { note?: string };
      const note = input.note?.trim();
      if (!note) return;

      onAddNote(context.id, note);
      addToolOutput({
        tool: "addContactNote",
        toolCallId: toolCall.toolCallId,
        output: `Saved the note for ${context.name}.`,
      });
    },
  });

  const send = useCallback((text: string) => {
    const message = text.trim();
    if (!canSendChatMessage(message, status)) return;
    sendMessage({ text: message }, { body: { context } });
  }, [context, sendMessage, status]);

  return { error, messages, send, status, stop };
}
