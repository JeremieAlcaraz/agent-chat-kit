/** Untrusted browser hints, never an authentication/authorization capability. */
export type ChatScreenSnapshot = Readonly<{
  version: 1;
  view: string;
  selectedIds: readonly string[];
  filters: Readonly<Record<string, string | number | boolean | null>>;
  locale: string;
  timeZone: string;
  tabId: string;
  conversationId: string;
  turnId: string;
}>;

/** actorId/resourceId MUST be provided by the application server, not browser hints. */
export type ChatTurnBinding = Readonly<{
  actorId: string;
  resourceId: string;
  tabId: string;
  conversationId: string;
  turnId: string;
}>;
export type ChatSourceReference = Readonly<{ id: string; label: string; destination: string }>;
export type ChatPresentationEvent = Readonly<{
  version: 1;
  binding: ChatTurnBinding;
} & (
  | { type: "references"; references: readonly ChatSourceReference[] }
  | { type: "proposal"; proposalId: string; actionId: string; revision: number }
  | { type: "operation"; operationId: string; status: "applying" | "applied" | "rejected" | "conflict" | "uncertain" }
  | { type: "invalidate"; keys: readonly string[] }
  | { type: "navigate"; destination: string }
)>;

export class ChatScreenValidationError extends Error {
  constructor() { super("Invalid bounded chat screen/presentation data."); this.name = "ChatScreenValidationError"; }
}
function check(condition: unknown): asserts condition { if (!condition) throw new ChatScreenValidationError(); }
function object(value: unknown, keys: readonly string[]): Record<string, unknown> {
  check(value && typeof value === "object" && !Array.isArray(value));
  const prototype = Object.getPrototypeOf(value);
  check(prototype === Object.prototype || prototype === null);
  check(Object.keys(value).every(key => keys.includes(key)));
  return value as Record<string, unknown>;
}
function id(value: unknown): string {
  check(typeof value === "string" && /^[A-Za-z0-9._:-]{1,128}$/.test(value));
  return value;
}
function text(value: unknown, max: number): string {
  check(typeof value === "string" && value.length > 0 && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value));
  return value;
}
function ids(value: unknown, max: number): readonly string[] {
  check(Array.isArray(value) && value.length <= max);
  const result = value.map(id);
  check(new Set(result).size === result.length);
  return Object.freeze(result);
}

/** Deep-copy/freeze one turn; navigation must produce a new snapshot for the next turn. */
export function snapshotChatScreen(value: unknown, allowedViews: readonly string[]): ChatScreenSnapshot {
  const v = object(value, ["version", "view", "selectedIds", "filters", "locale", "timeZone", "tabId", "conversationId", "turnId"]);
  check(v.version === 1 && typeof v.view === "string" && allowedViews.includes(v.view));
  const filters = object(v.filters, Object.keys((v.filters && typeof v.filters === "object") ? v.filters : {}));
  check(Object.keys(filters).length <= 8);
  const safeFilters: Record<string, string | number | boolean | null> = Object.create(null);
  for (const [key, entry] of Object.entries(filters)) {
    check(/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(key));
    check(entry === null || typeof entry === "boolean" || (typeof entry === "number" && Number.isFinite(entry)) || (typeof entry === "string" && entry.length <= 200 && !/[\u0000-\u001f\u007f]/.test(entry)));
    safeFilters[key] = entry as string | number | boolean | null;
  }
  const locale = text(v.locale, 35); check(/^[A-Za-z0-9-]+$/.test(locale));
  const timeZone = text(v.timeZone, 80);
  try { new Intl.DateTimeFormat(locale, { timeZone }); } catch { throw new ChatScreenValidationError(); }
  return Object.freeze({ version: 1, view: v.view, selectedIds: ids(v.selectedIds, 10), filters: Object.freeze(safeFilters), locale, timeZone,
    tabId: id(v.tabId), conversationId: id(v.conversationId), turnId: id(v.turnId) });
}

export function bindChatTurn(serverScope: { actorId: string; resourceId: string }, screen: ChatScreenSnapshot): ChatTurnBinding {
  return Object.freeze({ actorId: id(serverScope.actorId), resourceId: id(serverScope.resourceId), tabId: id(screen.tabId), conversationId: id(screen.conversationId), turnId: id(screen.turnId) });
}
export function assertChatTurn(actual: ChatTurnBinding, expected: ChatTurnBinding): void {
  check(["actorId", "resourceId", "tabId", "conversationId", "turnId"].every(key => actual[key as keyof ChatTurnBinding] === expected[key as keyof ChatTurnBinding]));
}

/** Navigation intent only. Applications still authorize/allowlist the destination. */
export function localChatDestination(value: unknown): string {
  const result = text(value, 512);
  check(result.startsWith("/") && !result.startsWith("//") && !/[\\?#%\s]/.test(result));
  check(result.split("/").every(part => part !== "." && part !== ".."));
  check(new URL(result, "https://chat.invalid").origin === "https://chat.invalid");
  return result;
}

export function parseChatPresentationEvent(value: unknown, expected: ChatTurnBinding): ChatPresentationEvent {
  const v = object(value, ["version", "binding", "type", "references", "proposalId", "actionId", "revision", "operationId", "status", "keys", "destination"]);
  check(v.version === 1);
  const b = object(v.binding, ["actorId", "resourceId", "tabId", "conversationId", "turnId"]);
  const binding = Object.freeze({ actorId: id(b.actorId), resourceId: id(b.resourceId), tabId: id(b.tabId), conversationId: id(b.conversationId), turnId: id(b.turnId) });
  assertChatTurn(binding, expected);
  const base = { version: 1 as const, binding };
  const only = (keys: string[]) => check(Object.keys(v).every(k => ["version", "binding", "type", ...keys].includes(k)));
  switch (v.type) {
    case "references": {
      only(["references"]); check(Array.isArray(v.references) && v.references.length <= 20);
      const references = Object.freeze(v.references.map(raw => { const r = object(raw, ["id", "label", "destination"]); return Object.freeze({ id: id(r.id), label: text(r.label, 200), destination: localChatDestination(r.destination) }); }));
      return Object.freeze({ ...base, type: v.type, references });
    }
    case "proposal":
      only(["proposalId", "actionId", "revision"]); check(Number.isSafeInteger(v.revision) && (v.revision as number) > 0);
      return Object.freeze({ ...base, type: v.type, proposalId: id(v.proposalId), actionId: id(v.actionId), revision: v.revision as number });
    case "operation":
      only(["operationId", "status"]); check(["applying", "applied", "rejected", "conflict", "uncertain"].includes(v.status as string));
      return Object.freeze({ ...base, type: v.type, operationId: id(v.operationId), status: v.status as "applying" | "applied" | "rejected" | "conflict" | "uncertain" });
    case "invalidate":
      only(["keys"]); return Object.freeze({ ...base, type: v.type, keys: ids(v.keys, 20) });
    case "navigate":
      only(["destination"]); return Object.freeze({ ...base, type: v.type, destination: localChatDestination(v.destination) });
    default: throw new ChatScreenValidationError();
  }
}
