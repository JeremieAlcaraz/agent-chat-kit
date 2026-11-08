import { spawnSync } from "node:child_process";
import {
  cp,
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AI_SDK_LATEST_TESTED_VERSION,
  AI_SDK_MIN_VERSION,
  AI_SDK_PEER_RANGE,
  PI_SDK_PEER_RANGE,
} from "./compatibility-policy.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const aiSdkLatestMatrixVersion = process.env.AI_SDK_MATRIX_LATEST ?? AI_SDK_LATEST_TESTED_VERSION;
const fixture = join(root, "test", "fixtures", "consumer");
const keep = process.argv.includes("--keep");
const pnpm = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
const workspace = await mkdtemp(join(tmpdir(), "ai-chat-sdk-consumer-"));
const artifacts = join(workspace, "artifacts");
const consumer = join(workspace, "consumer");

function run(command, args, cwd = root) {
  console.log(`\n> ${command} ${args.join(" ")}`);
  const result = spawnSync(command, args, {
    cwd,
    stdio: "inherit",
    env: process.env,
  });
  if (result.status !== 0) {
    throw new Error(`${command} exited with status ${result.status}`);
  }
}

function capture(command, args, cwd = root) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    env: process.env,
  });
  if (result.status !== 0) {
    throw new Error(result.stderr || `${command} exited with status ${result.status}`);
  }
  return result.stdout;
}

async function findTarball(fragment) {
  const files = await readdir(artifacts);
  const file = files.find((candidate) => candidate.includes(fragment) && candidate.endsWith(".tgz"));
  if (!file) throw new Error(`Missing tarball containing ${fragment}`);
  return join(artifacts, file);
}

const expectedEntries = {
  "@jeremie/chat-core": [
    "package/LICENSE",
    "package/README.md",
    "package/dist/contracts.d.ts",
    "package/dist/contracts.js",
    "package/dist/contracts.js.map",
    "package/dist/errors.d.ts",
    "package/dist/errors.js",
    "package/dist/errors.js.map",
    "package/dist/index.d.ts",
    "package/dist/index.js",
    "package/dist/index.js.map",
    "package/dist/runtime.d.ts",
    "package/dist/runtime.js",
    "package/dist/runtime.js.map",
    "package/dist/screen.d.ts",
    "package/dist/screen.js",
    "package/dist/screen.js.map",
    "package/dist/stream.d.ts",
    "package/dist/stream.js",
    "package/dist/stream.js.map",
    "package/package.json",
  ],
  "@jeremie/chat-actions": [
    "package/dist/approvals.d.ts",
    "package/dist/approvals.js",
    "package/dist/approvals.js.map",
    "package/LICENSE",
    "package/README.md",
    "package/dist/chat-tools.d.ts",
    "package/dist/chat-tools.js",
    "package/dist/chat-tools.js.map",
    "package/dist/contracts.d.ts",
    "package/dist/contracts.js",
    "package/dist/contracts.js.map",
    "package/dist/errors.d.ts",
    "package/dist/errors.js",
    "package/dist/errors.js.map",
    "package/dist/index.d.ts",
    "package/dist/index.js",
    "package/dist/index.js.map",
    "package/dist/runtime.d.ts",
    "package/dist/runtime.js",
    "package/dist/runtime.js.map",
    "package/package.json",
  ],
  "@jeremie/chat-pi": [
    "package/LICENSE",
    "package/README.md",
    "package/dist/contracts.d.ts",
    "package/dist/contracts.js",
    "package/dist/contracts.js.map",
    "package/dist/model-catalog.d.ts",
    "package/dist/model-catalog.js",
    "package/dist/model-catalog.js.map",
    "package/dist/model-resolution.d.ts",
    "package/dist/model-resolution.js",
    "package/dist/model-resolution.js.map",
    "package/dist/event-mapper.d.ts",
    "package/dist/event-mapper.js",
    "package/dist/event-mapper.js.map",
    "package/dist/index.d.ts",
    "package/dist/index.js",
    "package/dist/index.js.map",
    "package/dist/runtime.d.ts",
    "package/dist/runtime.js",
    "package/dist/runtime.js.map",
    "package/dist/sdk-session.d.ts",
    "package/dist/sdk-session.js",
    "package/dist/sdk-session.js.map",
    "package/dist/session-lifecycle.d.ts",
    "package/dist/session-lifecycle.js",
    "package/dist/session-lifecycle.js.map",
    "package/dist/session-store.d.ts",
    "package/dist/session-store.js",
    "package/dist/session-store.js.map",
    "package/package.json",
  ],
  "@jeremie/chat-ai-sdk": [
    "package/LICENSE",
    "package/README.md",
    "package/dist/event-stream.d.ts",
    "package/dist/event-stream.js",
    "package/dist/event-stream.js.map",
    "package/dist/index.d.ts",
    "package/dist/index.js",
    "package/dist/index.js.map",
    "package/dist/runtime.d.ts",
    "package/dist/runtime.js",
    "package/dist/runtime.js.map",
    "package/package.json",
  ],
  "@jeremie/chat-http": [
    "package/LICENSE",
    "package/README.md",
    "package/dist/errors.d.ts",
    "package/dist/errors.js",
    "package/dist/errors.js.map",
    "package/dist/handler.d.ts",
    "package/dist/handler.js",
    "package/dist/handler.js.map",
    "package/dist/index.d.ts",
    "package/dist/index.js",
    "package/dist/index.js.map",
    "package/package.json",
  ],
  "@jeremie/chat-hono": [
    "package/LICENSE",
    "package/README.md",
    "package/dist/index.d.ts",
    "package/dist/index.js",
    "package/dist/index.js.map",
    "package/package.json",
  ],
  "@jeremie/chat-ui": [
    "package/LICENSE", "package/README.md", "package/package.json",
    "package/dist/index.d.ts", "package/dist/index.js", "package/dist/index.js.map", "package/dist/styles.css",
    "package/dist/activity.d.ts", "package/dist/activity.js", "package/dist/activity.js.map",
    "package/dist/activity-view.d.ts", "package/dist/activity-view.js", "package/dist/activity-view.js.map",
    "package/dist/actions.d.ts", "package/dist/actions.js", "package/dist/actions.js.map",
    "package/dist/action-card.d.ts", "package/dist/action-card.js", "package/dist/action-card.js.map",
  ],
  "@jeremie/chat-client": [
    "package/LICENSE",
    "package/README.md",
    "package/dist/index.d.ts",
    "package/dist/index.js",
    "package/dist/index.js.map",
    "package/package.json",
  ],
};

async function inspectTarball(tarball, expectedName) {
  const details = await stat(tarball);
  if (details.size > 500_000) {
    throw new Error(`${expectedName} tarball is unexpectedly large: ${details.size} bytes`);
  }

  const entries = capture("tar", ["-tzf", tarball]).trim().split("\n").sort();
  const expected = expectedEntries[expectedName].toSorted();
  if (JSON.stringify(entries) !== JSON.stringify(expected)) {
    const missing = expected.filter((entry) => !entries.includes(entry));
    const unexpected = entries.filter((entry) => !expected.includes(entry));
    throw new Error(
      `${expectedName} tarball contents differ. Missing: ${missing.join(", ") || "none"}. ` +
      `Unexpected: ${unexpected.join(", ") || "none"}.`,
    );
  }

  const manifest = JSON.parse(capture("tar", ["-xOf", tarball, "package/package.json"]));
  if (manifest.name !== expectedName) {
    throw new Error(`Expected ${expectedName}, found ${manifest.name}`);
  }
  if (JSON.stringify(manifest).includes("workspace:")) {
    throw new Error(`${expectedName} still contains a workspace protocol`);
  }

  console.log(`✓ ${expectedName}: ${entries.length} files, ${details.size} bytes`);
  return manifest;
}

try {
  console.log(`Temporary consumer workspace: ${workspace}`);
  await mkdir(artifacts, { recursive: true });

  // Prove that package builds remove obsolete output before packing.
  for (const packageDirectory of ["chat-core", "chat-actions", "chat-pi", "chat-ai-sdk", "chat-http", "chat-hono", "chat-client", "chat-ui"]) {
    const dist = join(root, "packages", packageDirectory, "dist");
    await mkdir(dist, { recursive: true });
    await writeFile(join(dist, "stale-file-that-must-not-ship.js"), "throw new Error('stale');\n");
  }

  run(pnpm, ["--filter", "@jeremie/chat-core", "pack", "--pack-destination", artifacts]);
  run(pnpm, ["--filter", "@jeremie/chat-actions", "pack", "--pack-destination", artifacts]);
  run(pnpm, ["--filter", "@jeremie/chat-pi", "pack", "--pack-destination", artifacts]);
  run(pnpm, ["--filter", "@jeremie/chat-ai-sdk", "pack", "--pack-destination", artifacts]);
  run(pnpm, ["--filter", "@jeremie/chat-http", "pack", "--pack-destination", artifacts]);
  run(pnpm, ["--filter", "@jeremie/chat-hono", "pack", "--pack-destination", artifacts]);
  run(pnpm, ["--filter", "@jeremie/chat-client", "pack", "--pack-destination", artifacts]);

  run(pnpm, ["--filter", "@jeremie/chat-ui", "pack", "--pack-destination", artifacts]);
  const uiTarball = await findTarball("chat-ui");
  const uiManifest = await inspectTarball(uiTarball, "@jeremie/chat-ui");
  if (uiManifest.peerDependencies?.react !== ">=18.3.1 <20" || uiManifest.dependencies?.react || uiManifest.dependencies?.["react-dom"]
    || JSON.stringify(uiManifest.sideEffects) !== JSON.stringify(["./dist/styles.css"]) || uiManifest.exports?.["./styles.css"] !== "./dist/styles.css") {
    throw new Error("chat-ui must preserve its CSS export and compatible single React runtime");
  }
  const coreTarball = await findTarball("chat-core");
  const actionsTarball = await findTarball("chat-actions");
  const piTarball = await findTarball("chat-pi");
  const aiSdkTarball = await findTarball("chat-ai-sdk");
  const httpTarball = await findTarball("chat-http");
  const honoTarball = await findTarball("chat-hono");
  const clientTarball = await findTarball("chat-client");
  const coreManifest = await inspectTarball(coreTarball, "@jeremie/chat-core");
  const actionsManifest = await inspectTarball(actionsTarball, "@jeremie/chat-actions");
  const piManifest = await inspectTarball(piTarball, "@jeremie/chat-pi");
  const aiSdkManifest = await inspectTarball(aiSdkTarball, "@jeremie/chat-ai-sdk");
  const httpManifest = await inspectTarball(httpTarball, "@jeremie/chat-http");
  const honoManifest = await inspectTarball(honoTarball, "@jeremie/chat-hono");
  const clientManifest = await inspectTarball(clientTarball, "@jeremie/chat-client");

  if (uiManifest.dependencies?.["@jeremie/chat-core"] !== coreManifest.version || uiManifest.exports?.["./activity"]?.default !== "./dist/activity.js"
    || uiManifest.exports?.["./activity"]?.types !== "./dist/activity.d.ts") throw new Error("chat-ui activity projection must use the packed core and export its server-safe entry");
  if (uiManifest.dependencies?.["@jeremie/chat-actions"] !== actionsManifest.version || uiManifest.exports?.["./actions"]?.default !== "./dist/actions.js"
    || uiManifest.exports?.["./actions"]?.types !== "./dist/actions.d.ts") throw new Error("chat-ui proposal projection must use packed chat-actions contracts and its server-safe entry");
  if (actionsManifest.dependencies?.["@jeremie/chat-core"] !== coreManifest.version) {
    throw new Error("chat-actions does not depend on the packed chat-core version");
  }
  if (piManifest.dependencies?.["@jeremie/chat-core"] !== coreManifest.version) {
    throw new Error("chat-pi does not depend on the packed chat-core version");
  }
  if (piManifest.peerDependencies?.["@earendil-works/pi-coding-agent"] !== PI_SDK_PEER_RANGE) {
    throw new Error("chat-pi has an unexpected Pi SDK peer range");
  }
  if (piManifest.dependencies?.["@earendil-works/pi-coding-agent"]) {
    throw new Error("chat-pi installs a duplicate Pi SDK runtime");
  }
  if (aiSdkManifest.dependencies?.["@jeremie/chat-core"] !== coreManifest.version) {
    throw new Error("chat-ai-sdk does not depend on the packed chat-core version");
  }
  if (aiSdkManifest.peerDependencies?.ai !== AI_SDK_PEER_RANGE) {
    throw new Error("chat-ai-sdk has an unexpected AI SDK peer range");
  }
  if (httpManifest.dependencies?.["@jeremie/chat-core"] !== coreManifest.version) {
    throw new Error("chat-http does not depend on the packed chat-core version");
  }
  if (honoManifest.dependencies?.["@jeremie/chat-http"] !== httpManifest.version) {
    throw new Error("chat-hono does not depend on the packed chat-http version");
  }
  if (clientManifest.peerDependencies?.ai !== AI_SDK_PEER_RANGE) {
    throw new Error("chat-client has an unexpected AI SDK peer range");
  }

  const localCore = `file:${coreTarball.replaceAll("\\", "/")}`;
  const localHttp = `file:${httpTarball.replaceAll("\\", "/")}`;
  const localActions = `file:${actionsTarball.replaceAll("\\", "/")}`;

  async function validateConsumer(directory, aiVersion, reactVersion, reactTypesVersion, reactDomTypesVersion, executeFixture) {
    await cp(fixture, directory, { recursive: true });
    const templatePath = join(directory, "package.template.json");
    const manifest = JSON.parse(await readFile(templatePath, "utf8"));
    manifest.dependencies.ai = aiVersion;
    manifest.dependencies.react = reactVersion;
    manifest.dependencies["react-dom"] = reactVersion;
    manifest.devDependencies["@types/react"] = reactTypesVersion;
    manifest.devDependencies["@types/react-dom"] = reactDomTypesVersion;
    manifest.dependencies["@jeremie/chat-ui"] = `file:${uiTarball.replaceAll("\\", "/")}`;
    manifest.dependencies["@jeremie/chat-core"] = localCore;
    manifest.dependencies["@jeremie/chat-actions"] = localActions;
    manifest.dependencies["@jeremie/chat-pi"] = `file:${piTarball.replaceAll("\\", "/")}`;
    manifest.dependencies["@jeremie/chat-ai-sdk"] = `file:${aiSdkTarball.replaceAll("\\", "/")}`;
    manifest.dependencies["@jeremie/chat-http"] = localHttp;
    manifest.dependencies["@jeremie/chat-hono"] = `file:${honoTarball.replaceAll("\\", "/")}`;
    manifest.dependencies["@jeremie/chat-client"] = `file:${clientTarball.replaceAll("\\", "/")}`;
    await writeFile(join(directory, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    // Packed internal dependencies use publishable versions. Override them to
    // the exact local tarballs while the release is not yet in the registry.
    await writeFile(
      join(directory, "pnpm-workspace.yaml"),
      `packages:\n  - "."\n\noverrides:\n  "@jeremie/chat-core": "${localCore}"\n  "@jeremie/chat-http": "${localHttp}"\n  "@jeremie/chat-actions": "${localActions}"\n`,
    );
    await rm(templatePath);

    console.log(`\nConsumer fixture with ai@${aiVersion}, react@${reactVersion}: ${directory}`);
    // Consumer validation must not depend on arbitrary third-party install hooks;
    // all package artifacts under test are already built and packed above.
    run(pnpm, ["install", "--no-frozen-lockfile", "--ignore-scripts"], directory);
    run(pnpm, ["run", "check"], directory);
    if (executeFixture) run(pnpm, ["run", "start"], directory);
  }

  await validateConsumer(consumer, AI_SDK_MIN_VERSION, "18.3.1", "18.3.0", "18.3.0", true);
  await validateConsumer(join(workspace, "consumer-ai-latest"), aiSdkLatestMatrixVersion, "19.2.7", "19.2.17", "19.2.3", true);

  console.log("\n✓ Packaged external consumer validation passed for minimum and latest AI SDK 7");
  if (keep) console.log(`Kept temporary consumer at ${consumer}`);
} finally {
  if (!keep) await rm(workspace, { recursive: true, force: true });
}
