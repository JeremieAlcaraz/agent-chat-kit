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

async function defaultResourceLoader(
  options: PiSdkSessionOptions,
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
  options: PiSdkSessionOptions,
): PiChatSessionFactory<Request> {
  const cwd = resolve(options.cwd);
  const agentDir = resolve(options.agentDir);
  const allowedTools = normalizeToolAllowlist(options.allowedTools);
  let modelRuntimePromise: Promise<ModelRuntime> | undefined;

  return async (request) => {
    await mkdir(agentDir, { recursive: true, mode: 0o700 });
    const settingsManager = SettingsManager.create(cwd, agentDir);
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

    return {
      activeTools: Object.freeze([...activeTools]),
      subscribe(listener) {
        return result.session.subscribe((event) => listener(event as unknown as PiRuntimeEvent));
      },
      prompt(text) {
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
