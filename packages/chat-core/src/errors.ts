export class ChatCoreError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = new.target.name;
  }
}

export class ChatAuthorizationError extends ChatCoreError {}

export class ChatResourceNotFoundError extends ChatCoreError {}

export class ChatContextValidationError extends ChatCoreError {}

export class ChatMessageValidationError extends ChatCoreError {}

export class DuplicateChatPluginError extends ChatCoreError {
  readonly pluginName: string;

  constructor(pluginName: string) {
    super(`Chat plugin "${pluginName}" is registered more than once.`);
    this.pluginName = pluginName;
  }
}
