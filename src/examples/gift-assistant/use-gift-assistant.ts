"use client";

import type { ContactContext } from "./contact-context";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { useCallback, useState } from "react";
import type { ChatActivityRunStatus } from "@jeremie/chat-ui/activity";
import { giftRunOutcome } from "./presentation";
import { useReviewedDemo } from "./use-reviewed-demo";

export function useGiftAssistant({ context, reviewedDemo = false }: { context: ContactContext; reviewedDemo?: boolean }) {
  const demo = useReviewedDemo(reviewedDemo);
  const [outcomes, setOutcomes] = useState<Record<string, ChatActivityRunStatus>>({});
  const [requestOutcome, setRequestOutcome] = useState<ChatActivityRunStatus>("unknown");
  const { messages, sendMessage, setMessages, clearError, status, error, stop } = useChat({
    transport: new DefaultChatTransport({ api: reviewedDemo ? "/api/chat/reviewed/message" : "/api/chat",
      headers: reviewedDemo ? { "x-gift-demo": "1", "x-demo-chat": demo.session?.chatToken ?? "" } : undefined,
    }),
    onFinish(event) {
      const outcome = giftRunOutcome(event);
      setOutcomes(current => ({ ...current, [event.message.id]: outcome }));
      setRequestOutcome(outcome);
      if (reviewedDemo) void demo.refresh(); // Read status only; never confirm or replay a tool.
    },
    // Model tools only read or propose. Confirmation is a separate human request.
  });

  const send = useCallback((text: string) => {
    const message = text.trim();
    if (!message || status === "streaming" || status === "submitted" || reviewedDemo && (!demo.session || demo.initializing)) return;
    setRequestOutcome("running");
    void sendMessage({ text: message }, { body: { resource: { contactId: context.id, ...(reviewedDemo ? { conversationId: demo.session!.conversationId } : {}) } } });
  }, [context.id, sendMessage, status, reviewedDemo, demo.session, demo.initializing]);

  function reset() {
    if (status === "streaming" || status === "submitted" || demo.busy) return;
    setMessages([]);
    setOutcomes({});
    setRequestOutcome("unknown");
    clearError();
    if (reviewedDemo) void demo.initialize();
  }

  return { error, messages, send, status, stop, outcomes, requestOutcome, reset, demo };
}
