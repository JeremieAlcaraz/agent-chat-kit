export class ChatHttpRequestValidationError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = new.target.name;
  }
}

export class ChatHttpPayloadTooLargeError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = new.target.name;
  }
}

export type ChatHttpErrorDescriptor = {
  status: number;
  code: string;
  message: string;
};
