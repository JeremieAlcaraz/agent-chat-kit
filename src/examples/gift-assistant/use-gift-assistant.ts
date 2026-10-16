"use client";

import type { ContactContext } from "./contact-context";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { useCallback, useState } from "react";
import type { ChatActivityRunStatus } from "@jeremie/chat-ui/activity";
import { giftRunOutcome } from "./presentation";

export function useGiftAssistant({ context }: { context: ContactContext }) {
  const [outcomes, setOutcomes] = useState<Record<string, ChatActivityRunStatus>>({});
  const [requestOutcome, setRequestOutcome] = useState<ChatActivityRunStatus>("unknown");
  const { messages, sendMessage, setMessages, clearError, status, error, stop } = useChat({
    transport: new DefaultChatTransport({ api: "/api/chat" }),
    onFinish(event) {
      const outcome = giftRunOutcome(event);
      setOutcomes(current => ({ ...current, [event.message.id]: outcome }));
      setRequestOutcome(outcome);
    },
    // Server-owned read-only tools only. No automatic client mutation or tool-result replay.
  });

  const send = useCallback((text: string) => {
    const message = text.trim();
    if (!message || status === "streaming" || status === "submitted") return;
    setRequestOutcome("running");
    void sendMessage({ text: message }, { body: { resource: { contactId: context.id } } });
  }, [context.id, sendMessage, status]);

  function reset() {
    if (status === "streaming" || status === "submitted") return;
    setMessages([]);
    setOutcomes({});
    setRequestOutcome("unknown");
    clearError();
  }

  return { error, messages, send, status, stop, outcomes, requestOutcome, reset };
}
