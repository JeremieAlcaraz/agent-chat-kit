import {
  ChatAuthorizationError,
  ChatContextValidationError,
  ChatMessageValidationError,
  ChatResourceNotFoundError,
  type ChatExecutionMetadata,
  type ChatSchema,
  type MaybePromise,
} from "@jeremie/chat-core";
import {
  ChatHttpPayloadTooLargeError,
  ChatHttpRequestValidationError,
  type ChatHttpErrorDescriptor,
} from "./errors.js";

export type ChatHttpExecutionInput<Actor, Resource> = {
  actor: Actor;
  resource: Resource;
  messages: unknown;
  abortSignal: AbortSignal;
  metadata: ChatExecutionMetadata;
};

export type ChatHttpHandler = (request: Request) => Promise<Response>;

export type ChatHttpLimits = {
  maxBodyBytes: number;
  maxMessages: number;
  maxRequestIdLength: number;
};

export const DEFAULT_CHAT_HTTP_LIMITS: Readonly<ChatHttpLimits> = Object.freeze({
  maxBodyBytes: 1_048_576,
  maxMessages: 100,
  maxRequestIdLength: 128,
});

export type ChatHttpHandlerOptions<Actor, Resource> = {
  resourceSchema: ChatSchema<Resource>;
  resolveActor: (request: Request) => MaybePromise<Actor>;
  execute: (input: ChatHttpExecutionInput<Actor, Resource>) => Promise<Response>;
  createMetadata?: (request: Request) => MaybePromise<Record<string, unknown>>;
  mapError?: (error: unknown) => ChatHttpErrorDescriptor | undefined;
  limits?: Partial<ChatHttpLimits>;
};

function defaultErrorDescriptor(error: unknown): ChatHttpErrorDescriptor {
  if (error instanceof ChatHttpPayloadTooLargeError) {
    return { status: 413, code: "payload_too_large", message: "The chat request is too large." };
  }
  if (error instanceof ChatHttpRequestValidationError) {
    return { status: 400, code: "invalid_request", message: "The chat request is invalid." };
  }
  if (error instanceof ChatMessageValidationError) {
    return { status: 400, code: "invalid_request", message: "The chat messages are invalid." };
  }
  if (error instanceof ChatAuthorizationError) {
    return { status: 403, code: "forbidden", message: "Access to this chat resource is forbidden." };
  }
  if (error instanceof ChatResourceNotFoundError) {
    return {
      status: 404,
      code: "resource_not_found",
      message: "The requested chat resource was not found.",
    };
  }
  if (error instanceof ChatContextValidationError) {
    return { status: 500, code: "invalid_server_context", message: "The server produced an invalid chat context." };
  }
  if (error instanceof DOMException && error.name === "AbortError") {
    return { status: 499, code: "request_aborted", message: "The chat request was aborted." };
  }
  return { status: 500, code: "internal_error", message: "The chat request failed." };
}

function errorResponse(error: ChatHttpErrorDescriptor, requestId: string) {
  return Response.json(
    { error: { code: error.code, message: error.message, requestId } },
    {
      status: error.status,
      headers: { "x-request-id": requestId },
    },
  );
}

function withRequestId(response: Response, requestId: string) {
  const headers = new Headers(response.headers);
  headers.set("x-request-id", requestId);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function validatePositiveInteger(name: string, value: number) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new RangeError(`${name} must be a positive safe integer.`);
  }
  return value;
}

function resolveLimits(limits: Partial<ChatHttpLimits> | undefined): ChatHttpLimits {
  return {
    maxBodyBytes: validatePositiveInteger(
      "limits.maxBodyBytes",
      limits?.maxBodyBytes ?? DEFAULT_CHAT_HTTP_LIMITS.maxBodyBytes,
    ),
    maxMessages: validatePositiveInteger(
      "limits.maxMessages",
      limits?.maxMessages ?? DEFAULT_CHAT_HTTP_LIMITS.maxMessages,
    ),
    maxRequestIdLength: validatePositiveInteger(
      "limits.maxRequestIdLength",
      limits?.maxRequestIdLength ?? DEFAULT_CHAT_HTTP_LIMITS.maxRequestIdLength,
    ),
  };
}

function resolveRequestId(request: Request, maxLength: number) {
  const candidate = request.headers.get("x-request-id");
  if (
    candidate
    && candidate.length <= maxLength
    && /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u.test(candidate)
  ) {
    return candidate;
  }
  return crypto.randomUUID();
}

async function readWithAbort(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  signal: AbortSignal,
) {
  if (signal.aborted) throw signal.reason;
  return new Promise<ReadableStreamReadResult<Uint8Array>>((resolve, reject) => {
    const onAbort = () => {
      void reader.cancel(signal.reason).catch(() => {});
      reject(signal.reason ?? new DOMException("The request was aborted.", "AbortError"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    reader.read().then(resolve, reject).finally(() => {
      signal.removeEventListener("abort", onAbort);
    });
  });
}

async function readJsonBody(request: Request, maxBodyBytes: number) {
  const declaredLength = request.headers.get("content-length");
  if (declaredLength) {
    const parsedLength = Number(declaredLength);
    if (Number.isFinite(parsedLength) && parsedLength > maxBodyBytes) {
      throw new ChatHttpPayloadTooLargeError("The declared request body exceeds the configured limit.");
    }
  }
  if (!request.body) {
    throw new ChatHttpRequestValidationError("The request body must contain JSON.");
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await readWithAbort(reader, request.signal);
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > maxBodyBytes) {
      await reader.cancel("payload_too_large").catch(() => {});
      throw new ChatHttpPayloadTooLargeError("The streamed request body exceeds the configured limit.");
    }
    chunks.push(value);
  }

  const bodyBytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bodyBytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    const text = new TextDecoder().decode(bodyBytes).replace(/^\uFEFF/u, "");
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new ChatHttpRequestValidationError("The request body must be valid JSON.", { cause: error });
  }
}

async function parseBody<Resource>(
  request: Request,
  schema: ChatSchema<Resource>,
  limits: ChatHttpLimits,
) {
  const body = await readJsonBody(request, limits.maxBodyBytes);
  if (!body || typeof body !== "object" || !("resource" in body) || !("messages" in body)) {
    throw new ChatHttpRequestValidationError("The request body must contain resource and messages fields.");
  }
  if (Array.isArray(body.messages) && body.messages.length > limits.maxMessages) {
    throw new ChatHttpPayloadTooLargeError("The chat history exceeds the configured message limit.");
  }

  let resource: Resource;
  try {
    resource = schema.parse(body.resource);
  } catch (error) {
    throw new ChatHttpRequestValidationError("The chat resource is invalid.", { cause: error });
  }

  return { resource, messages: body.messages };
}

export function createChatHttpHandler<Actor, Resource>(
  options: ChatHttpHandlerOptions<Actor, Resource>,
): ChatHttpHandler {
  const limits = resolveLimits(options.limits);
  return async (request) => {
    const requestId = resolveRequestId(request, limits.maxRequestIdLength);
    if (request.method !== "POST") {
      return Response.json(
        { error: { code: "method_not_allowed", message: "Only POST is supported.", requestId } },
        { status: 405, headers: { allow: "POST", "x-request-id": requestId } },
      );
    }

    try {
      const { resource, messages } = await parseBody(request, options.resourceSchema, limits);
      const [actor, customMetadata] = await Promise.all([
        options.resolveActor(request),
        options.createMetadata?.(request) ?? {},
      ]);
      const metadata: ChatExecutionMetadata = Object.freeze({
        ...customMetadata,
        requestId,
      });
      const response = await options.execute({
        actor,
        resource,
        messages,
        abortSignal: request.signal,
        metadata,
      });
      return withRequestId(response, requestId);
    } catch (error) {
      const descriptor = request.signal.aborted
        ? { status: 499, code: "request_aborted", message: "The chat request was aborted." }
        : options.mapError?.(error) ?? defaultErrorDescriptor(error);
      return errorResponse(descriptor, requestId);
    }
  };
}
