import type { ChatHttpHandler } from "@jeremie/chat-http";
import type { Env, Handler } from "hono";

/** Adapt a portable Web Request handler to a Hono route without business logic. */
export function createHonoChatHandler<E extends Env = Env>(
  handler: ChatHttpHandler,
): Handler<E> {
  return (context) => handler(context.req.raw);
}
