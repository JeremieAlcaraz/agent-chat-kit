import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  createAgentSession,
  DefaultResourceLoader,
  ModelRuntime,
  SessionManager,
  SettingsManager,
  type ResourceLoader,
} from "@earendil-works/pi-coding-agent";
import type {
  PiChatSessionFactory,
  PiRuntimeEvent,
  PiSdkSessionOptions,
} from "./contracts.js";

import { CloverModelError } from "./model-catalog.js";
import { modelMetadata, type PiSdkModelSelection } from "./model-resolution.js";

function normalizeToolAllowlist(tools: readonly string[]): string[] {
  const normalized = tools.map((tool) => tool.trim());
  if (normalized.some((tool) => !/^[A-Za-z0-9_-]{1,128}$/u.test(tool))) {
    throw new TypeError("Pi tool names must be explicit bounded identifiers.");
  }
  if (new Set(normalized).size !== normalized.length) {
    throw new TypeError("Pi tool allowlists must not contain duplicates.");
  }
  return normalized;
}

async function defaultResourceLoader<Request>(
  options: PiSdkSessionOptions<Request>,
  cwd: string,
  agentDir: string,
  settingsManager: SettingsManager,
): Promise<ResourceLoader> {
  const loader = new DefaultResourceLoader({
    cwd,
    agentDir,
    settingsManager,
    additionalExtensionPaths: options.additionalExtensionPaths
      ? [...options.additionalExtensionPaths]
      : undefined,
    additionalSkillPaths: options.additionalSkillPaths
      ? [...options.additionalSkillPaths]
      : undefined,
    additionalPromptTemplatePaths: options.additionalPromptTemplatePaths
      ? [...options.additionalPromptTemplatePaths]
      : undefined,
  });
  await loader.reload();
  return loader;
}

/** Create fresh, in-memory Pi sessions. Durable multi-session ownership belongs to session stores. */
export function createPiSdkSessionFactory<Request>(
  options: PiSdkSessionOptions<Request>,
): PiChatSessionFactory<Request> {
  const cwd = resolve(options.cwd);
  const agentDir = resolve(options.agentDir);
  const allowedTools = normalizeToolAllowlist(options.allowedTools);
  let modelRuntimePromise: Promise<ModelRuntime> | undefined;

  return async (request) => {
    await mkdir(agentDir, { recursive: true, mode: 0o700 });
    const selection = options.resolveModel ? structuredClone(await options.resolveModel(request)) : undefined;
    if (options.resolveModel) modelMetadata(selection!); // Never turn an invalid explicit result into legacy fallback.
    const loadedSettings = SettingsManager.create(cwd, agentDir);
    // Native setModel/setThinkingLevel persist defaults. Explicit request selection must not.
    const memory = {
      global: JSON.stringify(loadedSettings.getGlobalSettings()),
      project: JSON.stringify(loadedSettings.getProjectSettings()),
    };
    const settingsManager = selection ? SettingsManager.fromStorage({
      withLock(scope, fn) { const updated = fn(memory[scope]); if (updated !== undefined) memory[scope] = updated; },
    }, { projectTrusted: loadedSettings.isProjectTrusted() }) : loadedSettings;
    const resourceLoader = await defaultResourceLoader(
      options,
      cwd,
      agentDir,
      settingsManager,
    );
    modelRuntimePromise ??= ModelRuntime.create({
      authPath: join(agentDir, "auth.json"),
      modelsPath: join(agentDir, "models.json"),
      modelsStorePath: join(agentDir, "models-store.json"),
    });
    const modelRuntime = await modelRuntimePromise;
    const sessionManager = SessionManager.inMemory(cwd);
    const result = await createAgentSession({
      cwd,
      agentDir,
      modelRuntime,
      noTools: "all",
      tools: allowedTools,
      resourceLoader,
      settingsManager,
      sessionManager,
      model: selection ? structuredClone(selection.model) : undefined,
      thinkingLevel: selection?.thinkingLevel,
    });

    if (result.extensionsResult.errors.length > 0) {
      result.session.dispose();
      throw new Error("Pi failed to load one or more configured extensions.");
    }

    const activeTools = result.session.agent.state.tools.map((tool) => tool.name);
    const activeSet = new Set(activeTools);
    const missing = allowedTools.filter((tool) => !activeSet.has(tool));
    const unexpected = activeTools.filter((tool) => !allowedTools.includes(tool));
    if (missing.length > 0 || unexpected.length > 0) {
      result.session.dispose();
      throw new Error("Pi active tools do not match the configured allowlist.");
    }

    let expected = selection ? structuredClone(selection) : undefined;
    const verifyModel = () => {
      if (!expected) return;
      const actual = result.session.model;
      if (actual?.samplingParams && ["model", "reasoning", "reasoning_effort"].some(key => Object.hasOwn(actual.samplingParams!, key))) throw new CloverModelError("model_selection_mismatch");
      if (!actual || actual.provider !== expected.model.provider || actual.id !== expected.model.id
        || actual.api !== expected.model.api || actual.baseUrl !== expected.model.baseUrl
        || result.session.thinkingLevel !== expected.thinkingLevel) throw new CloverModelError("model_selection_mismatch");
    };
    const verifyAuthEndpoint = async (selected: PiSdkModelSelection) => {
      const auth = await modelRuntime.getAuth(selected.model);
      if (!auth) throw new CloverModelError("model_auth_unavailable");
      if (auth.auth.baseUrl && auth.auth.baseUrl.replace(/\/$/, "") !== selected.model.baseUrl.replace(/\/$/, "")) {
        throw new CloverModelError("model_endpoint_mismatch");
      }
    };
    // Guard every inference turn, not just initial state: trusted extensions may change models.
    const stream = result.session.agent.streamFunction;
    if (selection) result.session.agent.streamFunction = async (model, context, streamOptions) => {
      verifyModel();
      if (expected && (model.id !== expected.model.id || model.provider !== expected.model.provider
        || model.api !== expected.model.api || model.baseUrl !== expected.model.baseUrl)) throw new CloverModelError("model_selection_mismatch");
      for (const params of [model.samplingParams, streamOptions?.samplingParams]) {
        if (params && ["model", "reasoning", "reasoning_effort"].some(key => Object.hasOwn(params, key))) throw new CloverModelError("model_selection_mismatch");
      }
      if (expected) await verifyAuthEndpoint(expected);
      return stream(model, context, streamOptions);
    };
    try {
      verifyModel();
      if (selection) {
        await verifyAuthEndpoint(selection);
        options.onModelResolved?.(modelMetadata(selection), request);
      }
    } catch (error) { result.session.dispose(); throw error; }

    return {
      activeTools: Object.freeze([...activeTools]),
      get model() {
        const actual = result.session.model;
        return actual ? modelMetadata({ model: actual, thinkingLevel: result.session.thinkingLevel }) : undefined;
      },
      async selectModel(selected) {
        if (!options.resolveModel) throw new CloverModelError("model_selection_not_configured");
        modelMetadata(selected);
        const next = structuredClone(selected);
        await verifyAuthEndpoint(next);
        // Preserve conversation history and store lease; no key/default settings writes.
        await result.session.setModel(structuredClone(next.model));
        result.session.setThinkingLevel(next.thinkingLevel);
        expected = next;
        verifyModel();
      },
      subscribe(listener) {
        return result.session.subscribe((event) => listener(event as unknown as PiRuntimeEvent));
      },
      async prompt(text) {
        verifyModel();
        if (expected) await verifyAuthEndpoint(expected);
        return result.session.prompt(text);
      },
      abort() {
        return result.session.abort();
      },
      dispose() {
        result.session.dispose();
      },
    };
  };
}
