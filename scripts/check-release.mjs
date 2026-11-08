import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { PI_SDK_PEER_RANGE } from "./compatibility-policy.mjs";
import { satisfies, valid } from "semver";
import {
  AI_SDK_LATEST_TESTED_VERSION,
  AI_SDK_MIN_VERSION,
  AI_SDK_PEER_RANGE,
  SUPPORTED_NODE_RANGE,
} from "./compatibility-policy.mjs";
import { loadReleaseConfig } from "./release-config.mjs";

const packageDirectories = ["chat-core", "chat-actions", "chat-pi", "chat-ai-sdk", "chat-http", "chat-hono", "chat-client", "chat-ui"];
const releaseConfig = loadReleaseConfig({});
const expectedRegistry = releaseConfig.registry;
const manifests = [];
const changesetConfig = JSON.parse(await readFile(path.join(".changeset", "config.json"), "utf8"));

for (const directory of packageDirectories) {
  const packageRoot = path.join("packages", directory);
  const manifest = JSON.parse(await readFile(path.join(packageRoot, "package.json"), "utf8"));
  manifests.push(manifest);

  for (const field of ["name", "version", "description", "license", "author", "repository", "homepage", "bugs", "exports"]) {
    if (!manifest[field]) throw new Error(`${manifest.name ?? directory} is missing package metadata: ${field}`);
  }
  if (manifest.private) throw new Error(`${manifest.name} must be publishable`);
  if (manifest.license !== "MIT") throw new Error(`${manifest.name} must use the repository MIT license`);
  if (manifest.engines?.node !== SUPPORTED_NODE_RANGE) throw new Error(`${manifest.name} has an unexpected Node support range`);
  if (manifest.publishConfig?.registry !== expectedRegistry) throw new Error(`${manifest.name} has an unexpected registry`);
  if (manifest.repository?.url !== releaseConfig.repositoryGitUrl) throw new Error(`${manifest.name} has an unexpected repository URL`);
  if (manifest.homepage !== releaseConfig.repositoryUrl) throw new Error(`${manifest.name} has an unexpected homepage`);
  if (manifest.bugs !== `${releaseConfig.repositoryUrl}/issues`) throw new Error(`${manifest.name} has an unexpected issue tracker URL`);
  const expectedSideEffects = manifest.name === "@jeremie/chat-ui" ? ["./dist/styles.css"] : false;
  if (JSON.stringify(manifest.sideEffects) !== JSON.stringify(expectedSideEffects)) throw new Error(`${manifest.name} has an unexpected sideEffects policy`);
  if (manifest.name === "@jeremie/chat-ui" && (manifest.exports?.["./styles.css"] !== "./dist/styles.css"
    || manifest.peerDependencies?.react !== ">=18.3.1 <20" || manifest.dependencies?.react || manifest.dependencies?.["react-dom"])) {
    throw new Error("chat-ui must export its CSS and use the reviewed React peer, not install a duplicate runtime");
  }
  if (manifest.exports?.["."]?.types !== "./dist/index.d.ts") throw new Error(`${manifest.name} must export declarations first`);
  if (manifest.exports?.["."]?.default !== "./dist/index.js") throw new Error(`${manifest.name} must export ESM runtime code`);

  await readFile(path.join(packageRoot, "LICENSE"), "utf8");
  await readFile(path.join(packageRoot, "README.md"), "utf8");
  await readFile(path.join(packageRoot, "etc", `${directory}.api.md`), "utf8");

  const mapFiles = (await readdir(path.join(packageRoot, "dist"))).filter((file) => file.endsWith(".map"));
  if (mapFiles.length === 0) throw new Error(`${manifest.name} does not publish JavaScript source maps`);
  for (const mapFile of mapFiles) {
    const map = JSON.parse(await readFile(path.join(packageRoot, "dist", mapFile), "utf8"));
    if (!Array.isArray(map.sourcesContent) || map.sourcesContent.some((source) => typeof source !== "string")) {
      throw new Error(`${manifest.name}/${mapFile} must embed sourcesContent`);
    }
  }
}

if (changesetConfig.privatePackages !== false) {
  throw new Error("Changesets must not version private examples");
}

const expectedPackageNames = manifests.map((manifest) => manifest.name).toSorted();
const fixedGroup = changesetConfig.fixed?.[0]?.toSorted();
if (JSON.stringify(fixedGroup) !== JSON.stringify(expectedPackageNames)) {
  throw new Error("Changesets must keep every published package in one fixed release group");
}

const versions = new Set(manifests.map((manifest) => manifest.version));
if (versions.size !== 1) throw new Error("Published packages must share one fixed version");
const [version] = versions;
if (!valid(version)) throw new Error(`Invalid package version: ${version}`);

const piManifest = manifests.find((candidate) => candidate.name === "@jeremie/chat-pi");
if (piManifest?.peerDependencies?.["@earendil-works/pi-coding-agent"] !== PI_SDK_PEER_RANGE) {
  throw new Error("@jeremie/chat-pi must declare the reviewed Pi SDK compatibility range");
}
if (piManifest?.dependencies?.["@earendil-works/pi-coding-agent"]) {
  throw new Error("@jeremie/chat-pi must not install a second Pi SDK runtime");
}

for (const packageName of ["@jeremie/chat-ai-sdk", "@jeremie/chat-client"]) {
  const manifest = manifests.find((candidate) => candidate.name === packageName);
  const range = manifest?.peerDependencies?.ai;
  if (
    range !== AI_SDK_PEER_RANGE
    || !satisfies(AI_SDK_MIN_VERSION, range)
    || !satisfies(AI_SDK_LATEST_TESTED_VERSION, range)
    || satisfies("8.0.0", range)
  ) {
    throw new Error(`${packageName} must support compatible AI SDK 7 releases and reject AI SDK 8`);
  }
  if (manifest.dependencies?.ai) throw new Error(`${packageName} must not install a second AI SDK runtime`);
}

const releaseTag = process.env.RELEASE_TAG;
if (releaseTag && releaseTag !== `v${version}`) {
  throw new Error(`Release tag ${releaseTag} does not match package version v${version}`);
}
if (releaseTag) {
  const changesetFiles = (await readdir(".changeset")).filter((file) => file.endsWith(".md") && file !== "README.md");
  const pendingChangesets = [];
  for (const file of changesetFiles) {
    const content = await readFile(path.join(".changeset", file), "utf8");
    const frontmatter = content.match(/^---\n([\s\S]*?)\n---/u)?.[1].trim();
    if (frontmatter) pendingChangesets.push(file);
  }
  if (pendingChangesets.length > 0) {
    throw new Error(`Release tag has unconsumed version changesets: ${pendingChangesets.join(", ")}`);
  }
}

console.log(`Release policy passed for ${manifests.length} packages at v${version}.`);
