"use client";

import type { ContactContext } from "@/lib/contact-context";
import { useContactAssistant } from "./use-contact-assistant";
import {
  Conversation,
  ConversationContent,
  ConversationEmptyState,
  ConversationScrollButton,
} from "@/components/ai-elements/conversation";
import {
  Message,
  MessageContent,
  MessageResponse,
} from "@/components/ai-elements/message";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Suggestion,
  Suggestions,
} from "@/components/ai-elements/suggestion";
import {
  Tool,
  ToolContent,
  ToolHeader,
  ToolInput,
  ToolOutput,
} from "@/components/ai-elements/tool";
import { Badge } from "@/components/ui/badge";
import { FormEvent, useState } from "react";
import { SparklesIcon } from "lucide-react";

type ToolPart = {
  type: string;
  state?: string;
  input?: unknown;
  output?: unknown;
  errorText?: string;
  toolName?: string;
  toolCallId?: string;
};

type GiftAssistantProps = {
  context: ContactContext;
  onAddNote: (contactId: string, note: string) => void;
};

export function GiftAssistant({ context, onAddNote }: GiftAssistantProps) {
  const [input, setInput] = useState("");
  const [openTools, setOpenTools] = useState<Record<string, boolean>>({});
  const { messages, send, status, error, stop } = useContactAssistant({ context, onAddNote });
  const isBusy = status === "streaming" || status === "submitted";

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    send(input);
    setInput("");
  }

  return (
    <section className="gift-assistant" aria-label="Gift assistant conversation">
      <header className="flex items-start justify-between border-b px-5 py-4">
        <div>
          <div className="flex items-center gap-2">
            <SparklesIcon className="size-4 text-muted-foreground" />
            <p className="font-medium text-sm">Gift assistant</p>
          </div>
          <p className="mt-1 text-muted-foreground text-xs">Helping with {context.name}</p>
        </div>
        <Badge variant={isBusy ? "secondary" : "outline"}>{isBusy ? "Thinking" : "Ready"}</Badge>
      </header>

      <Conversation className="min-h-0 flex-1">
        <ConversationContent>
          {messages.length === 0 ? (
            <ConversationEmptyState
              description="Ask for a considerate gift idea or save something worth remembering."
              icon={<SparklesIcon className="size-5" />}
              title="Start a conversation"
            />
          ) : messages.map((message) => (
            <Message from={message.role} key={message.id}>
              <MessageContent>
                {message.parts.map((part, index) => {
                  if (part.type === "text") {
                    return <MessageResponse key={index}>{part.text}</MessageResponse>;
                  }

                  if (part.type.startsWith("tool-") || part.type === "dynamic-tool") {
                    const toolPart = part as ToolPart;
                    const toolKey = toolPart.toolCallId ?? `${message.id}-${index}`;
                    const isOpen = openTools[toolKey] ?? toolPart.state !== "output-available";
                    return (
                      <Tool
                        key={toolKey}
                        onOpenChange={(open) => setOpenTools((current) => ({ ...current, [toolKey]: open }))}
                        open={isOpen}
                      >
                        <ToolHeader
                          state={toolPart.state as never}
                          toolName={toolPart.toolName}
                          type={toolPart.type as never}
                        />
                        <ToolContent>
                          {toolPart.input ? <ToolInput input={toolPart.input as never} /> : null}
                          {toolPart.state === "output-available" || toolPart.state === "output-error" ? (
                            <ToolOutput
                              errorText={toolPart.errorText as never}
                              output={toolPart.output as never}
                            />
                          ) : null}
                        </ToolContent>
                      </Tool>
                    );
                  }

                  return null;
                })}
              </MessageContent>
            </Message>
          ))}
        </ConversationContent>
        <ConversationScrollButton />
      </Conversation>

      <div className="border-t p-4">
        {messages.length === 0 ? (
          <Suggestions className="mb-3">
            <Suggestion
              onClick={send}
              suggestion={`Suggest three considerate gifts for ${context.name}.`}
            >
              Gift ideas
            </Suggestion>
            <Suggestion
              onClick={send}
              suggestion={`Remember that ${context.name} likes handmade objects.`}
            >
              Add a note
            </Suggestion>
          </Suggestions>
        ) : null}
        <form className="flex flex-col gap-2" onSubmit={submit}>
          <Textarea
            disabled={isBusy}
            onChange={(event) => setInput(event.currentTarget.value)}
            placeholder={`Ask about ${context.name}…`}
            rows={3}
            value={input}
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground text-xs">AI Elements conversation</span>
            <Button disabled={!input.trim() && !isBusy} onClick={isBusy ? stop : undefined} type={isBusy ? "button" : "submit"}>
              {isBusy ? "Stop" : "Send"}
            </Button>
          </div>
        </form>
        {error ? <p className="mt-2 text-destructive text-xs">{error.message}</p> : null}
        <p className="mt-3 text-muted-foreground text-xs">AI can make mistakes. Verify important information.</p>
      </div>
    </section>
  );
}
