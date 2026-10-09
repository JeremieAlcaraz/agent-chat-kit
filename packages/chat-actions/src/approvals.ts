import type { MaybePromise } from "@jeremie/chat-core";
import type { ChatAction, ChatActionContext } from "./contracts.js";
import { executePreparedChatAction, prepareChatAction } from "./runtime.js";

/** Application-owned canonical identities, never spread from model arguments. */
export type ChatProposalScope = { actorId: string; resourceId: string; conversationId: string };
export type ChatProposalStatus = "proposed" | "rejected" | "expired" | "stale" | "applying" | "applied" | "uncertain";
export type ChatProposalReview = { revision: string; before: unknown; after: unknown };
export type ChatProposal = {
  id: string; version: number; scope: ChatProposalScope;
  actionId: string; actionVersion: number; input: unknown; review: ChatProposalReview;
  status: ChatProposalStatus; expiresAt: number; output?: unknown;
};
/** CAS must be atomic. Persistence alone does NOT make the business effect atomic. */
export type ChatProposalStore = {
  create: (proposal: ChatProposal) => MaybePromise<void>;
  get: (id: string) => MaybePromise<ChatProposal | undefined>;
  list: (scope: ChatProposalScope) => MaybePromise<ChatProposal[]>;
  compareAndSwap: (id: string, expected: { version: number; status: ChatProposalStatus }, next: ChatProposal) => MaybePromise<boolean>;
};
export type ChatApprovalErrorCode = "not_found" | "forbidden" | "conflict" | "expired" | "stale" | "invalid_proposal" | "unavailable" | "uncertain";
export class ChatApprovalError extends Error {
  constructor(readonly code: ChatApprovalErrorCode) {
    super(`Proposal operation refused: ${code}.`);
    this.name = "ChatApprovalError";
  }
}

/** Normalized proposal inputs must be stable JSON; reject lossy/cyclic values. */
function canonicalJson(value: unknown, seen = new Set<object>()): string {
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value)) return JSON.stringify(value);
  if (typeof value !== "object" || !value || seen.has(value)) throw new ChatApprovalError("invalid_proposal");
  seen.add(value);
  let result: string;
  if (Array.isArray(value)) result = `[${Array.from(value, (item) => canonicalJson(item, seen)).join(",")}]`;
  else {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) throw new ChatApprovalError("invalid_proposal");
    result = `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key], seen)}`).join(",")}}`;
  }
  seen.delete(value);
  return result;
}
function sameScope(a: ChatProposalScope, b: ChatProposalScope) {
  return a.actorId === b.actorId && a.resourceId === b.resourceId && a.conversationId === b.conversationId;
}
export type ChatApprovalControllerOptions<Input, Output, Actor, Resource, Context> = {
  action: ChatAction<Input, Output, Actor, Resource, Context>;
  store: ChatProposalStore;
  scope: (context: ChatActionContext<Actor, Resource, Context>) => ChatProposalScope;
  /** Must authenticate the human route/capability using server-owned context. */
  authorizeHuman: (context: ChatActionContext<Actor, Resource, Context>) => MaybePromise<boolean>;
  /** Capture preview and target revision together. No mutation here. */
  review: (input: Input, context: ChatActionContext<Actor, Resource, Context>) => MaybePromise<ChatProposalReview>;
  ttlMs?: number;
  clock?: () => number;
};
export type ChatApprovalController<Actor, Resource, Context> = {
  propose: (input: unknown, context: ChatActionContext<Actor, Resource, Context>) => Promise<ChatProposal>;
  edit: (id: string, version: number, input: unknown, context: ChatActionContext<Actor, Resource, Context>) => Promise<ChatProposal>;
  reject: (id: string, version: number, context: ChatActionContext<Actor, Resource, Context>) => Promise<ChatProposal>;
  confirm: (id: string, version: number, context: ChatActionContext<Actor, Resource, Context>) => Promise<ChatProposal>;
};

/** One action, injected store; no registry, HTTP routes, provider or database. */
export function createChatApprovalController<Input, Output, Actor, Resource, Context>(
  options: ChatApprovalControllerOptions<Input, Output, Actor, Resource, Context>,
): ChatApprovalController<Actor, Resource, Context> {
  const { action, store } = options;
  const readClock = options.clock ?? Date.now;
  const clock = () => {
    try { const now = readClock(); if (!Number.isSafeInteger(now)) throw new Error("Invalid clock"); return now; }
    catch { throw new ChatApprovalError("unavailable"); }
  };
  const ttl = options.ttlMs ?? 300_000;
  if (action.kind !== "mutation" || !Number.isSafeInteger(ttl) || ttl < 1) throw new TypeError("A mutation and positive TTL are required.");
  type ContextValue = ChatActionContext<Actor, Resource, Context>;
  const io = async <T>(call: () => MaybePromise<T>): Promise<T> => {
    try { return await call(); } catch { throw new ChatApprovalError("unavailable"); }
  };
  const scopeFor = (context: ContextValue) => {
    try {
      const scope = options.scope(context);
      if (![scope.actorId, scope.resourceId, scope.conversationId].every((value) => typeof value === "string" && value.trim().length > 0)) throw new Error("Invalid scope");
      return { actorId: scope.actorId, resourceId: scope.resourceId, conversationId: scope.conversationId };
    } catch { throw new ChatApprovalError("invalid_proposal"); }
  };
  const human = async (context: ContextValue) => {
    let allowed: boolean;
    try { allowed = await options.authorizeHuman(context); }
    catch { throw new ChatApprovalError("unavailable"); }
    if (allowed !== true) throw new ChatApprovalError("forbidden");
  };
  const owned = async (id: string, version: number, context: ContextValue) => {
    const record = await io(() => store.get(id));
    if (!record) throw new ChatApprovalError("not_found");
    if (!sameScope(record.scope, scopeFor(context))) throw new ChatApprovalError("forbidden");
    if (!Number.isSafeInteger(version) || record.version !== version || record.actionId !== action.id) throw new ChatApprovalError("conflict");
    return record;
  };
  const change = async (record: ChatProposal, updates: Partial<ChatProposal>) => {
    const next = { ...record, ...updates };
    if (await io(() => store.compareAndSwap(record.id, { version: record.version, status: record.status }, next)) !== true) throw new ChatApprovalError("conflict");
    return structuredClone(next);
  };
  const pending = async (record: ChatProposal) => {
    if (record.status !== "proposed") throw new ChatApprovalError("conflict");
    if (record.expiresAt <= clock()) {
      await change(record, { status: "expired" });
      throw new ChatApprovalError("expired");
    }
    if (record.actionVersion !== action.version) {
      await change(record, { status: "stale" });
      throw new ChatApprovalError("stale");
    }
  };
  const preview = async (input: Input, context: ContextValue) => {
    try {
      const review = await options.review(structuredClone(input), context);
      if (typeof review.revision !== "string" || !review.revision.length) throw new Error("Missing revision");
      canonicalJson(review.before); canonicalJson(review.after);
      // Defensive copy: mutable application previews cannot change stored inputs.
      return structuredClone(review);
    } catch { throw new ChatApprovalError("unavailable"); }
  };
  return {
    async propose(input, context) {
      const parsed = await prepareChatAction(action, input, context);
      const normalized = JSON.parse(canonicalJson(parsed)) as Input;
      const scope = scopeFor(context);
      const review = await preview(normalized, context);
      const proposal: ChatProposal = {
        id: crypto.randomUUID(), version: 1, scope, actionId: action.id, actionVersion: action.version,
        input: normalized, review, status: "proposed", expiresAt: clock() + ttl,
      };
      await io(() => store.create(proposal));
      return structuredClone(proposal);
    },
    async edit(id, version, input, context) {
      await human(context);
      const record = await owned(id, version, context);
      await pending(record);
      const parsed = await prepareChatAction(action, input, context);
      const normalized = JSON.parse(canonicalJson(parsed)) as Input;
      const review = await preview(normalized, context);
      await pending(record);
      return change(record, { version: record.version + 1, input: normalized, review, expiresAt: clock() + ttl });
    },
    async reject(id, version, context) {
      await human(context);
      const record = await owned(id, version, context);
      if (record.status === "rejected") return record;
      await pending(record);
      return change(record, { status: "rejected" });
    },
    async confirm(id, version, context) {
      await human(context);
      const record = await owned(id, version, context);
      // An applied result is cached; unresolved effects are NEVER automatically retried.
      if (["applied", "applying", "uncertain"].includes(record.status)) return record;
      await pending(record);
      const executionContext: ContextValue = { ...context, operationId: record.id,
        metadata: { ...context.metadata, expectedRevision: record.review.revision } };
      const parsed = await prepareChatAction(action, record.input, executionContext);
      if (canonicalJson(parsed) !== canonicalJson(record.input)) {
        await change(record, { status: "stale" });
        throw new ChatApprovalError("stale");
      }
      const current = await preview(parsed, executionContext);
      if (current.revision !== record.review.revision) {
        await change(record, { status: "stale" });
        throw new ChatApprovalError("stale");
      }
      await pending(record);
      let applying: ChatProposal;
      try { applying = await change(record, { status: "applying" }); }
      catch (error) {
        if (!(error instanceof ChatApprovalError) || error.code !== "conflict") throw error;
        const latest = await owned(id, version, context);
        if (["applied", "applying", "uncertain"].includes(latest.status)) return latest;
        throw error;
      }
      try {
        // The domain handler MUST atomically check expectedRevision with the effect.
        const output = await executePreparedChatAction(action, parsed, executionContext);
        if (output !== undefined) canonicalJson(output);
        return await change(applying, { status: "applied", output });
      } catch {
        // Includes cancellation/output validation and failure to persist the result.
        // Even if recording uncertainty fails, `applying` remains non-replayable.
        try { return await change(applying, { status: "uncertain" }); }
        catch { throw new ChatApprovalError("uncertain"); }
      }
    },
  };
}

/** Demo/tests ONLY. Volatile; no guarantee after restart or around external effects. */
export function createMemoryChatProposalStore(options: { maxRecords?: number } = {}): ChatProposalStore {
  const records = new Map<string, ChatProposal>();
  const max = options.maxRecords ?? 1000;
  if (!Number.isSafeInteger(max) || max < 1) throw new TypeError("Positive memory-store limit required.");
  return {
    create(record) {
      if (records.has(record.id) || records.size >= max) throw new ChatApprovalError("unavailable");
      records.set(record.id, structuredClone(record));
    },
    get(id) { const record = records.get(id); return record ? structuredClone(record) : undefined; },
    list(scope) { return [...records.values()].filter((record) => sameScope(record.scope, scope)).map((record) => structuredClone(record)); },
    compareAndSwap(id, expected, next) {
      const current = records.get(id);
      if (!current || current.version !== expected.version || current.status !== expected.status) return false;
      if (next.id !== id || next.actionId !== current.actionId || !sameScope(next.scope, current.scope)) throw new ChatApprovalError("invalid_proposal");
      records.set(id, structuredClone(next));
      return true;
    },
  };
}
