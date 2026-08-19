import type { MaybePromise } from "@jeremie/chat-core";
import type {
  PiChatSession,
  PiChatSessionLease,
  PiChatSessionOutcome,
} from "./contracts.js";

/** Server-resolved identity; no field is a Pi session ID or filesystem path. */
export type PiSessionIdentity = {
  readonly actorKey: string;
  readonly channelKey: string;
  readonly conversationKey: string;
};

/** Atomic acquisition input supplied by the lifecycle executor. */
export type PiSessionStoreAcquireOptions = {
  identity: PiSessionIdentity;
  createSession: () => MaybePromise<PiChatSession>;
};

/**
 * Atomic live-session store contract. Implementations must reject concurrent acquisition, retain
 * only completed leases, invalidate cancelled or failed leases, and abort active sessions on delete.
 */
export type PiSessionStore = {
  acquire(options: PiSessionStoreAcquireOptions): MaybePromise<PiChatSessionLease>;
  delete(identity: PiSessionIdentity): MaybePromise<boolean>;
  sweepExpired(): MaybePromise<number>;
  dispose(): MaybePromise<void>;
};

/** Configuration for process-local live session retention. */
export type InMemoryPiSessionStoreOptions = {
  /** Idle lifetime refreshed after every completed run. */
  ttlMs: number;
  /** Injectable monotonic wall-clock source for deterministic expiry tests. */
  now?: () => number;
  /** Operator-only cleanup diagnostics. */
  onError?: (error: unknown) => void;
};

/** A second run attempted to acquire the same actor/channel/conversation session. */
export class PiSessionBusyError extends Error {
  override readonly name = "PiSessionBusyError";

  constructor() {
    super("A Pi session already has an active run.");
  }
}

/** The session store is shutting down and accepts no new work. */
export class PiSessionStoreDisposedError extends Error {
  override readonly name = "PiSessionStoreDisposedError";

  constructor() {
    super("The Pi session store has been disposed.");
  }
}

/** Session creation completed after its identity was explicitly removed. */
export class PiSessionUnavailableError extends Error {
  override readonly name = "PiSessionUnavailableError";

  constructor() {
    super("The Pi session became unavailable during acquisition.");
  }
}

const IDENTITY_PATTERN = /^[A-Za-z0-9_-][A-Za-z0-9._:@-]{0,127}$/u;
const MAX_TTL_MS = 365 * 24 * 60 * 60 * 1_000;

function assertIdentityPart(name: string, value: unknown): asserts value is string {
  if (typeof value !== "string" || !IDENTITY_PATTERN.test(value)) {
    throw new TypeError(
      `Pi session ${name} must be a bounded server-owned identifier without path separators.`,
    );
  }
}

/** Validate and copy a server-owned actor/channel/conversation identity. */
export function definePiSessionIdentity(identity: PiSessionIdentity): PiSessionIdentity {
  if (!identity || typeof identity !== "object") {
    throw new TypeError("Pi session identity must be an object.");
  }
  assertIdentityPart("actorKey", identity.actorKey);
  assertIdentityPart("channelKey", identity.channelKey);
  assertIdentityPart("conversationKey", identity.conversationKey);
  return Object.freeze({
    actorKey: identity.actorKey,
    channelKey: identity.channelKey,
    conversationKey: identity.conversationKey,
  });
}

function identityKey(identity: PiSessionIdentity): string {
  return JSON.stringify([
    identity.actorKey,
    identity.channelKey,
    identity.conversationKey,
  ]);
}

type CreatingEntry = {
  state: "creating";
  task: Promise<PiChatSession>;
  discarded: boolean;
  cleanupTask?: Promise<void>;
};

type ActiveEntry = {
  state: "active";
  session: PiChatSession;
  token: symbol;
};

type IdleEntry = {
  state: "idle";
  session: PiChatSession;
  expiresAt: number;
};

type SessionEntry = CreatingEntry | ActiveEntry | IdleEntry;

class InMemoryPiSessionStore implements PiSessionStore {
  private readonly entries = new Map<string, SessionEntry>();
  private readonly ttlMs: number;
  private readonly clock: () => number;
  private readonly onError: ((error: unknown) => void) | undefined;
  private disposed = false;

  constructor(options: InMemoryPiSessionStoreOptions) {
    if (
      !Number.isSafeInteger(options.ttlMs)
      || options.ttlMs < 1
      || options.ttlMs > MAX_TTL_MS
    ) {
      throw new TypeError("Pi session ttlMs must be an integer between 1 and 31536000000.");
    }
    this.ttlMs = options.ttlMs;
    this.clock = options.now ?? Date.now;
    this.onError = options.onError;
    this.readNow();
  }

  async acquire(options: PiSessionStoreAcquireOptions): Promise<PiChatSessionLease> {
    if (this.disposed) throw new PiSessionStoreDisposedError();
    const identity = definePiSessionIdentity(options.identity);
    if (typeof options.createSession !== "function") {
      throw new TypeError("Pi session acquisition requires a session factory.");
    }
    const key = identityKey(identity);
    let entry = this.entries.get(key);
    let expiredCleanup: Promise<void> | undefined;

    if (entry?.state === "idle" && entry.expiresAt <= this.readNow()) {
      this.entries.delete(key);
      expiredCleanup = this.closeSession(entry.session, false);
      entry = undefined;
    }
    if (entry?.state === "creating" || entry?.state === "active") {
      throw new PiSessionBusyError();
    }
    if (entry?.state === "idle") {
      return this.activate(key, entry.session);
    }

    const creating: CreatingEntry = {
      state: "creating",
      task: Promise.resolve(expiredCleanup).then(options.createSession),
      discarded: false,
    };
    this.entries.set(key, creating);

    let session: PiChatSession;
    try {
      session = await creating.task;
    } catch (error) {
      if (this.entries.get(key) === creating) this.entries.delete(key);
      throw error;
    }

    if (this.disposed || creating.discarded || this.entries.get(key) !== creating) {
      await this.discardCreating(creating);
      if (this.disposed) throw new PiSessionStoreDisposedError();
      throw new PiSessionUnavailableError();
    }

    return this.activate(key, session);
  }

  async delete(identity: PiSessionIdentity): Promise<boolean> {
    const key = identityKey(definePiSessionIdentity(identity));
    const entry = this.entries.get(key);
    if (!entry) return false;
    this.entries.delete(key);

    if (entry.state === "creating") {
      entry.discarded = true;
      await this.discardCreating(entry);
    } else {
      await this.closeSession(entry.session, entry.state === "active");
    }
    return true;
  }

  async sweepExpired(): Promise<number> {
    const now = this.readNow();
    const expired: IdleEntry[] = [];
    for (const [key, entry] of this.entries) {
      if (entry.state === "idle" && entry.expiresAt <= now) {
        this.entries.delete(key);
        expired.push(entry);
      }
    }
    await Promise.all(expired.map((entry) => this.closeSession(entry.session, false)));
    return expired.length;
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    const entries = [...this.entries.values()];
    this.entries.clear();
    await Promise.all(entries.map(async (entry) => {
      if (entry.state === "creating") {
        entry.discarded = true;
        await this.discardCreating(entry);
      } else {
        await this.closeSession(entry.session, entry.state === "active");
      }
    }));
  }

  private activate(key: string, session: PiChatSession): PiChatSessionLease {
    const token = Symbol("pi-session-lease");
    const active: ActiveEntry = { state: "active", session, token };
    this.entries.set(key, active);
    let released = false;
    return {
      session,
      release: async (outcome) => {
        if (released) return;
        released = true;
        await this.release(key, token, session, outcome);
      },
    };
  }

  private async release(
    key: string,
    token: symbol,
    session: PiChatSession,
    outcome: PiChatSessionOutcome,
  ): Promise<void> {
    const current = this.entries.get(key);
    if (current?.state !== "active" || current.token !== token) return;
    if (outcome === "completed" && !this.disposed) {
      try {
        this.entries.set(key, {
          state: "idle",
          session,
          expiresAt: this.readNow() + this.ttlMs,
        });
        return;
      } catch (error) {
        this.entries.delete(key);
        await this.closeSession(session, false);
        throw error;
      }
    }
    this.entries.delete(key);
    await this.closeSession(session, false);
  }

  private async discardCreating(entry: CreatingEntry): Promise<void> {
    entry.cleanupTask ??= entry.task.then(
      (session) => this.closeSession(session, false),
      () => undefined,
    );
    await entry.cleanupTask;
  }

  private async closeSession(session: PiChatSession, abort: boolean): Promise<void> {
    if (abort) {
      try {
        await session.abort();
      } catch (error) {
        this.reportError(error);
      }
    }
    try {
      session.dispose();
    } catch (error) {
      this.reportError(error);
    }
  }

  private readNow(): number {
    const now = this.clock();
    if (!Number.isFinite(now) || now < 0) {
      throw new TypeError("Pi session clock must return a finite non-negative timestamp.");
    }
    return now;
  }

  private reportError(error: unknown): void {
    try {
      this.onError?.(error);
    } catch {
      // Cleanup diagnostics cannot interrupt store state transitions.
    }
  }
}

/** Create a process-local store for live Pi sessions with atomic per-identity leases. */
export function createInMemoryPiSessionStore(
  options: InMemoryPiSessionStoreOptions,
): PiSessionStore {
  return new InMemoryPiSessionStore(options);
}
