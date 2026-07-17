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

export type ChatHttpHandlerOptions<Actor, Resource> = {
  resourceSchema: ChatSchema<Resource>;
  resolveActor: (request: Request) => MaybePromise<Actor>;
  execute: (input: ChatHttpExecutionInput<Actor, Resource>) => Promise<Response>;
  createMetadata?: (request: Request) => MaybePromise<Record<string, unknown>>;
  mapError?: (error: unknown) => ChatHttpErrorDescriptor | undefined;
};

function defaultErrorDescriptor(error: unknown): ChatHttpErrorDescriptor {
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

async function parseBody<Resource>(request: Request, schema: ChatSchema<Resource>) {
  let body: unknown;
  try {
    body = await request.json();
  } catch (error) {
    throw new ChatHttpRequestValidationError("The request body must be valid JSON.", { cause: error });
  }

  if (!body || typeof body !== "object" || !("resource" in body) || !("messages" in body)) {
    throw new ChatHttpRequestValidationError("The request body must contain resource and messages fields.");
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
  return async (request) => {
    const requestId = request.headers.get("x-request-id") || crypto.randomUUID();
    if (request.method !== "POST") {
      return Response.json(
        { error: { code: "method_not_allowed", message: "Only POST is supported.", requestId } },
        { status: 405, headers: { allow: "POST", "x-request-id": requestId } },
      );
    }

    try {
      const [{ resource, messages }, actor, customMetadata] = await Promise.all([
        parseBody(request, options.resourceSchema),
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
