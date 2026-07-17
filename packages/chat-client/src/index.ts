import {
  AbstractChat,
  DefaultChatTransport,
  type ChatInit,
  type ChatState,
  type ChatStatus,
  type HttpChatTransportInitOptions,
  type UIMessage,
} from "ai";

export type ObservableChatSnapshot<Message extends UIMessage> = {
  readonly status: ChatStatus;
  readonly error: Error | undefined;
  readonly messages: readonly Message[];
};

export type ObservableChatOptions<Message extends UIMessage> = Omit<
  ChatInit<Message>,
  "messages"
> & {
  messages?: Message[];
  onChange: (snapshot: ObservableChatSnapshot<Message>) => void;
};

/**
 * Minimal observable state around AI SDK's framework-neutral chat runtime.
 * UI frameworks can subscribe through onChange without pulling React into the package.
 */
export class ObservableChat<Message extends UIMessage = UIMessage> extends AbstractChat<Message> {
  constructor({ messages = [], onChange, ...options }: ObservableChatOptions<Message>) {
    let status: ChatStatus = "ready";
    let error: Error | undefined;
    let currentMessages = [...messages];

    const notify = () => onChange({ status, error, messages: currentMessages });
    const state: ChatState<Message> = {
      get status() {
        return status;
      },
      set status(value) {
        status = value;
        notify();
      },
      get error() {
        return error;
      },
      set error(value) {
        error = value;
        notify();
      },
      get messages() {
        return currentMessages;
      },
      set messages(value) {
        currentMessages = value;
        notify();
      },
      pushMessage(message) {
        currentMessages = [...currentMessages, message];
        notify();
      },
      popMessage() {
        currentMessages = currentMessages.slice(0, -1);
        notify();
      },
      replaceMessage(index, message) {
        const nextMessages = [...currentMessages];
        nextMessages[index] = message;
        currentMessages = nextMessages;
        notify();
      },
      snapshot<T>(thing: T) {
        return structuredClone(thing);
      },
    };

    super({ ...options, state });
    queueMicrotask(notify);
  }
}

export type PortableChatTransportOptions<
  Resource,
  Message extends UIMessage,
> = Pick<
  HttpChatTransportInitOptions<Message>,
  "api" | "credentials" | "headers" | "fetch"
> & {
  resource: Resource | (() => Resource | Promise<Resource>);
};

/** Create the AI SDK transport envelope expected by the portable HTTP handler. */
export function createPortableChatTransport<
  Resource,
  Message extends UIMessage = UIMessage,
>({ resource, ...options }: PortableChatTransportOptions<Resource, Message>) {
  return new DefaultChatTransport<Message>({
    ...options,
    prepareSendMessagesRequest: async ({ messages }) => ({
      body: {
        resource: typeof resource === "function"
          ? await (resource as () => Resource | Promise<Resource>)()
          : resource,
        messages,
      },
    }),
  });
}
