import type { ChatErrorEvent, MaybePromise } from "@jeremie/chat-core";

/** Bounded, sanitized catalog/resolution error. No provider payload or underlying cause. */
export class CloverModelError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "CloverModelError";
  }

  /** Explicit SDK failures, with an allowlist rather than forwarding arbitrary error messages/codes. */
  static toChatError(error: unknown): ChatErrorEvent {
    const known = error instanceof CloverModelError && [
      "invalid_catalog_configuration", "invalid_model_configuration", "invalid_model_selection",
      "catalog_cancelled", "catalog_timeout", "catalog_auth_unavailable", "catalog_auth_refused",
      "catalog_unavailable", "catalog_invalid", "catalog_limit", "catalog_superseded",
      "model_not_available", "model_capabilities_unavailable", "model_incompatible",
      "model_reasoning_unsupported", "model_selection_mismatch", "model_auth_unavailable",
      "model_endpoint_mismatch", "model_selection_not_configured",
    ].includes(error.code);
    return { type: "error", code: known ? error.code : "pi_execution_failed",
      message: known ? "The selected model could not be used. Refresh models or review server configuration." : "The assistant request failed.", retryable: false };
  }
}

/** Public discovery metadata; deliberately contains no provider-owned arbitrary fields. */
export type CloverModelCatalogSnapshot = {
  readonly models: readonly { readonly id: string }[];
  readonly fetchedAt: number;
  readonly expiresAt: number;
};

export type CloverModelCatalogOptions = {
  /** Explicit server-owned Clover /v1 endpoint; HTTPS, or loopback HTTP for tests. */
  baseUrl: string;
  /** Server-owned credential resolver. Never supplied by an HTTP request/browser. */
  getApiKey: () => MaybePromise<string>;
  fetch?: typeof globalThis.fetch;
  ttlMs?: number;
  timeoutMs?: number;
  maxModels?: number;
  maxResponseBytes?: number;
  /** Injected monotonic clock for testing. */
  now?: () => number;
};

export type CloverModelCatalog = {
  readonly baseUrl: string;
  list(options?: { refresh?: boolean; signal?: AbortSignal }): Promise<CloverModelCatalogSnapshot>;
};

function bounded(value: number, min: number, max: number): number {
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new CloverModelError("invalid_catalog_configuration");
  return value;
}

/** Normalize a configured endpoint, never a provider-returned or browser-provided URL. */
export function normalizeCloverBaseUrl(value: string): string {
  let url: URL;
  try { url = new URL(value); } catch { throw new CloverModelError("invalid_catalog_configuration"); }
  if (url.username || url.password || url.search || url.hash || !/^\/v1\/?$/.test(url.pathname)
    || !(url.protocol === "https:" || url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))) {
    throw new CloverModelError("invalid_catalog_configuration");
  }
  return url.origin + "/v1";
}

/** Create a server-only, single-snapshot cache. Failed refresh invalidates stale availability. */
export function createCloverModelCatalog(options: CloverModelCatalogOptions): CloverModelCatalog {
  const baseUrl = normalizeCloverBaseUrl(options.baseUrl);
  const ttl = bounded(options.ttlMs ?? 60_000, 0, 300_000);
  const timeout = bounded(options.timeoutMs ?? 10_000, 1, 60_000);
  const maxModels = bounded(options.maxModels ?? 500, 1, 2_000);
  const maxBytes = bounded(options.maxResponseBytes ?? 1_048_576, 1, 4_194_304);
  const fetcher = options.fetch ?? globalThis.fetch;
  const now = options.now ?? Date.now;
  let cached: CloverModelCatalogSnapshot | undefined;
  let generation = 0;
  type Flight = {
    controller: AbortController;
    promise: Promise<CloverModelCatalogSnapshot>;
    waiters: number;
    settled: boolean;
  };
  let flight: Flight | undefined;

  async function load(current: number, controller: AbortController): Promise<CloverModelCatalogSnapshot> {
    let timedOut = false;
    const cancelled = new Promise<never>((_resolve, reject) => {
      controller.signal.addEventListener("abort", () => reject(new CloverModelError(timedOut ? "catalog_timeout" : "catalog_cancelled")), { once: true });
    });
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeout);
    const fetchSnapshot = async (): Promise<CloverModelCatalogSnapshot> => {
      if (controller.signal.aborted) throw new CloverModelError("catalog_cancelled");
      const key = await options.getApiKey();
      if (controller.signal.aborted) throw new CloverModelError(timedOut ? "catalog_timeout" : "catalog_cancelled");
      if (typeof key !== "string" || !key.trim() || /[\r\n\0]/u.test(key)) throw new CloverModelError("catalog_auth_unavailable");
      const secret = key.trim();
      const response = await fetcher(baseUrl + "/models", {
        method: "GET", headers: { Authorization: `Bearer ${secret}`, Accept: "application/json" },
        redirect: "error", signal: controller.signal,
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new CloverModelError([401, 403].includes(response.status) ? "catalog_auth_refused" : "catalog_unavailable");
      }
      if (!response.body) throw new CloverModelError("catalog_invalid");
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        for (;;) {
          const part = await reader.read();
          if (part.done) break;
          size += part.value.byteLength;
          if (size > maxBytes) throw new CloverModelError("catalog_limit");
          chunks.push(part.value);
        }
      } finally { await reader.cancel().catch(() => {}); }
      let payload: unknown;
      try { payload = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
      catch { throw new CloverModelError("catalog_invalid"); }
      if (!payload || typeof payload !== "object" || !("data" in payload) || !Array.isArray(payload.data)
        || payload.data.length > maxModels || ("has_more" in payload && payload.has_more === true)) throw new CloverModelError("catalog_invalid");
      const ids = new Set<string>();
      for (const entry of payload.data) {
        if (!entry || typeof entry !== "object" || typeof entry.id !== "string"
          || !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/u.test(entry.id) || entry.id.includes(secret)) throw new CloverModelError("catalog_invalid");
        ids.add(entry.id);
      }
      const fetchedAt = now();
      return Object.freeze({ models: Object.freeze([...ids].sort().map(id => Object.freeze({ id }))), fetchedAt, expiresAt: fetchedAt + ttl });
    };
    try {
      const snapshot = await Promise.race([fetchSnapshot(), cancelled]);
      if (controller.signal.aborted) throw new CloverModelError(timedOut ? "catalog_timeout" : "catalog_cancelled");
      if (generation !== current) throw new CloverModelError("catalog_superseded");
      cached = snapshot;
      return snapshot;
    } catch (error) {
      if (generation === current) cached = undefined;
      throw error instanceof CloverModelError ? error : new CloverModelError("catalog_unavailable");
    } finally { clearTimeout(timer); controller.abort(); }
  }

  function start(): Flight {
    cached = undefined;
    const controller = new AbortController();
    const operation: Flight = { controller, promise: load(++generation, controller), waiters: 0, settled: false };
    flight = operation;
    operation.promise = operation.promise.finally(() => {
      operation.settled = true;
      if (flight === operation) flight = undefined;
    });
    return operation;
  }

  function wait(operation: Flight, signal?: AbortSignal): Promise<CloverModelCatalogSnapshot> {
    operation.waiters++;
    return new Promise((resolve, reject) => {
      let done = false;
      const finish = (error: unknown, snapshot?: CloverModelCatalogSnapshot) => {
        if (done) return;
        done = true;
        signal?.removeEventListener("abort", cancel);
        operation.waiters--;
        // One caller never cancels another's request. Abort only when nobody still needs it.
        if (!operation.settled && operation.waiters === 0) {
          if (flight === operation) flight = undefined;
          operation.controller.abort();
        }
        if (error) reject(error); else resolve(snapshot!);
      };
      const cancel = () => finish(new CloverModelError("catalog_cancelled"));
      operation.promise.then(snapshot => finish(undefined, snapshot), error => finish(error));
      signal?.addEventListener("abort", cancel, { once: true });
      if (signal?.aborted) cancel();
    });
  }

  return {
    baseUrl,
    async list({ refresh = false, signal } = {}) {
      if (signal?.aborted) throw new CloverModelError("catalog_cancelled");
      if (!refresh && cached && now() < cached.expiresAt) return cached;
      // Only an explicit refresh starts a newer generation while a load is pending.
      return wait(refresh || !flight ? start() : flight, signal);
    },
  };
}
