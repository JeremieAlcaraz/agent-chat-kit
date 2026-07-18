import {
  AbstractChat,
  DefaultChatTransport,
  type ChatInit,
  type ChatState,
  type ChatStatus,
  type HttpChatTransportInitOptions,
  type PrepareSendMessagesRequest,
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
  /** Receives observer failures without interrupting AI SDK state transitions. */
  onObserverError?: (error: unknown) => void;
};

/**
 * Minimal observable state around AI SDK's framework-neutral chat runtime.
 * Notifications are microtask-batched so observers cannot interrupt internal state changes.
 */
export class ObservableChat<Message extends UIMessage = UIMessage> extends AbstractChat<Message> {
  constructor({
    messages = [],
    onChange,
    onObserverError,
    ...options
  }: ObservableChatOptions<Message>) {
    let status: ChatStatus = "ready";
    let error: Error | undefined;
    let currentMessages = [...messages];
    let notificationQueued = false;

    const reportObserverError = (observerError: unknown) => {
      try {
        if (onObserverError) onObserverError(observerError);
        else console.error("ObservableChat onChange callback failed.", observerError);
      } catch (reportingError) {
        console.error("ObservableChat onObserverError callback failed.", reportingError);
      }
    };
    const notify = () => {
      if (notificationQueued) return;
      notificationQueued = true;
      queueMicrotask(() => {
        notificationQueued = false;
        try {
          onChange({ status, error, messages: [...currentMessages] });
        } catch (observerError) {
          reportObserverError(observerError);
        }
      });
    };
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
    notify();
  }
}

export type PortableChatTransportOptions<
  Resource,
  Message extends UIMessage,
> = Pick<
  HttpChatTransportInitOptions<Message>,
  "api" | "body" | "credentials" | "headers" | "fetch" | "prepareReconnectToStreamRequest"
> & {
  resource: Resource | (() => Resource | Promise<Resource>);
  /** Customize the request while preserving the required resource/messages envelope. */
  prepareRequest?: PrepareSendMessagesRequest<Message>;
};

/** Create the AI SDK transport envelope expected by the portable HTTP handler. */
export function createPortableChatTransport<
  Resource,
  Message extends UIMessage = UIMessage,
>({
  resource,
  prepareRequest,
  ...options
}: PortableChatTransportOptions<Resource, Message>) {
  return new DefaultChatTransport<Message>({
    ...options,
    prepareSendMessagesRequest: async (request) => {
      const customized = await prepareRequest?.(request);
      return {
        ...customized,
        body: {
          ...request.body,
          ...customized?.body,
          resource: typeof resource === "function"
            ? await (resource as () => Resource | Promise<Resource>)()
            : resource,
          messages: request.messages,
        },
      };
    },
  });
}
