import type { MaybePromise } from "@jeremie/chat-core";
import { CloverModelError, normalizeCloverBaseUrl, type CloverModelCatalog } from "./model-catalog.js";

/** Pi-compatible model definition supplied by reviewed server configuration, not ID inference. */
export type PiSdkModel = {
  id: string;
  name: string;
  provider: string;
  api: string;
  baseUrl: string;
  reasoning: boolean;
  input: ("text" | "image")[];
  contextWindow: number;
  maxTokens: number;
  cost: { input: number; output: number; cacheRead: number; cacheWrite: number };
  thinkingLevelMap?: Partial<Record<PiSdkThinkingLevel, string | null>>;
  samplingParams?: Record<string, unknown>;
  headers?: Record<string, string>;
  compat?: {
    supportsStore?: boolean;
    supportsMidConvoSystemMessages?: boolean;
    supportsStrictMode?: boolean;
    supportsOpenAIGrammarTools?: boolean;
    sessionAffinityFormat?: "openai" | "openai-nosession" | "openrouter";
    supportsLongCacheRetention?: boolean;
  };
};
export type PiSdkThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
export type PiSdkModelSelection = {
  readonly model: PiSdkModel;
  readonly thinkingLevel: PiSdkThinkingLevel;
};
/** Client-safe metadata of the model actually held by the Pi session. */
export type PiChatModelMetadata = {
  readonly provider: string;
  readonly id: string;
  readonly api: string;
  readonly thinkingLevel: PiSdkThinkingLevel;
};
export type CloverModelProfile = {
  readonly model: PiSdkModel;
  /** Explicit supported levels. Omitted means off only; no inference from model ID. */
  readonly thinkingLevels?: readonly PiSdkThinkingLevel[];
};
export type CloverModelResolverOptions = {
  catalog: CloverModelCatalog;
  provider: string;
  /** Trusted local registry or reviewed profile builder; undefined refuses unknown capabilities. */
  resolveProfile: (id: string) => MaybePromise<CloverModelProfile | undefined>;
  requiredApi?: "openai-responses" | "openai-completions";
};
export type CloverModelResolver = {
  resolve(selection: { id: string; thinkingLevel?: PiSdkThinkingLevel }, options?: { signal?: AbortSignal; refresh?: boolean }): Promise<PiSdkModelSelection>;
};

/** Resolve exact discovered IDs against explicit, provider-bound capability definitions. */
export function createCloverModelResolver(options: CloverModelResolverOptions): CloverModelResolver {
  if (!/^[A-Za-z0-9_-]{1,128}$/u.test(options.provider) || options.requiredApi !== undefined
    && !["openai-responses", "openai-completions"].includes(options.requiredApi)) throw new CloverModelError("invalid_model_configuration");
  const baseUrl = normalizeCloverBaseUrl(options.catalog.baseUrl);
  return {
    async resolve(selection, { signal, refresh } = {}) {
      if (!selection || typeof selection.id !== "string") throw new CloverModelError("model_not_available");
      const snapshot = await options.catalog.list({ signal, refresh });
      if (!snapshot.models.some(model => model.id === selection.id)) throw new CloverModelError("model_not_available");
      // The source of capabilities stays explicit. /models supplies IDs only.
      let profile: CloverModelProfile | undefined;
      let cancelLookup: () => void = () => {};
      const cancelled = new Promise<never>((_resolve, reject) => { cancelLookup = () => reject(new CloverModelError("catalog_cancelled")); });
      signal?.addEventListener("abort", cancelLookup, { once: true });
      try {
        if (signal?.aborted) throw new CloverModelError("catalog_cancelled");
        const lookup = Promise.resolve().then(() => options.resolveProfile(selection.id));
        profile = await (signal ? Promise.race([lookup, cancelled]) : lookup);
      } catch { throw new CloverModelError(signal?.aborted ? "catalog_cancelled" : "model_capabilities_unavailable"); }
      finally { signal?.removeEventListener("abort", cancelLookup); }
      if (signal?.aborted) throw new CloverModelError("catalog_cancelled");
      if (!profile) throw new CloverModelError("model_capabilities_unavailable");
      const model = profile.model;
      if (model.samplingParams && ["model", "reasoning", "reasoning_effort"].some(key => Object.hasOwn(model.samplingParams!, key))) throw new CloverModelError("model_incompatible");
      if (model.id !== selection.id || model.provider !== options.provider || normalizeCloverBaseUrl(model.baseUrl) !== baseUrl
        || !["openai-responses", "openai-completions"].includes(model.api) || options.requiredApi && model.api !== options.requiredApi) {
        throw new CloverModelError("model_incompatible");
      }
      const thinkingLevel = selection.thinkingLevel ?? "off";
      const levels = profile.thinkingLevels ?? ["off"];
      if (!levels.includes(thinkingLevel) || thinkingLevel !== "off" && !model.reasoning) throw new CloverModelError("model_reasoning_unsupported");
      try { return { model: structuredClone(model), thinkingLevel }; }
      catch { throw new CloverModelError("model_incompatible"); }
    },
  };
}

/** Projection excludes keys, endpoints, headers, sampling parameters and provider payloads. */
/** Reads only identity fields, so the live Pi session model (wider `compat` union in Pi 1.x) is accepted too. */
export function modelMetadata(selection: {
  readonly model: Pick<PiSdkModel, "provider" | "id" | "api" | "samplingParams">;
  readonly thinkingLevel: PiSdkThinkingLevel;
}): PiChatModelMetadata {
  if (!selection?.model || !["off", "minimal", "low", "medium", "high", "xhigh", "max"].includes(selection.thinkingLevel)
    || [selection.model.provider, selection.model.id, selection.model.api].some(value => typeof value !== "string" || !value || value.length > 200 || /[\r\n\0]/u.test(value))) {
    throw new CloverModelError("invalid_model_selection");
  }
  if (selection.model.samplingParams && ["model", "reasoning", "reasoning_effort"].some(key => Object.hasOwn(selection.model.samplingParams!, key))) {
    throw new CloverModelError("invalid_model_selection");
  }
  return Object.freeze({ provider: selection.model.provider, id: selection.model.id, api: selection.model.api, thinkingLevel: selection.thinkingLevel });
}
