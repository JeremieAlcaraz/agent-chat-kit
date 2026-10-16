import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import process from "node:process";
import { publishPackageGroup } from "./lib/package-publisher.mjs";
import { packageContentDigest } from "./lib/package-tarball.mjs";
import { loadReleaseConfig } from "./release-config.mjs";

const packageDirectories = ["chat-core", "chat-actions", "chat-pi", "chat-ai-sdk", "chat-http", "chat-hono", "chat-client", "chat-ui"];
const config = loadReleaseConfig();
const pnpm = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const destination = await mkdtemp(path.join(tmpdir(), "ai-chat-sdk-release-"));
const dryRun = process.env.RELEASE_DRY_RUN === "1";

function execute(command, args, options = {}) {
  const executable = command === "npm" ? npm : command;
  return spawnSync(executable, args, {
    stdio: options.capture ? "pipe" : "inherit",
    encoding: options.capture ? "utf8" : undefined,
    env: process.env,
  });
}

function run(command, args) {
  const result = execute(command, args);
  if (result.status !== 0) process.exit(result.status ?? 1);
}

async function compareExistingPackage(packageInfo) {
  const existingDirectory = await mkdtemp(path.join(tmpdir(), "ai-chat-sdk-existing-"));
  try {
    const result = execute("npm", [
      "pack",
      `${packageInfo.name}@${packageInfo.version}`,
      "--pack-destination",
      existingDirectory,
      "--registry",
      config.registry,
      "--ignore-scripts",
    ], { capture: true });
    if (result.status !== 0) {
      throw new Error(`Unable to download existing ${packageInfo.name}@${packageInfo.version} for comparison.`);
    }
    const existingTarball = (await readdir(existingDirectory)).find((file) => file.endsWith(".tgz"));
    if (!existingTarball) throw new Error(`Registry comparison tarball is missing for ${packageInfo.name}.`);
    const [localDigest, existingDigest] = await Promise.all([
      packageContentDigest(packageInfo.tarballPath),
      packageContentDigest(path.join(existingDirectory, existingTarball)),
    ]);
    return localDigest === existingDigest;
  } finally {
    await rm(existingDirectory, { recursive: true, force: true });
  }
}

try {
  const releasePackages = [];
  for (const directory of packageDirectories) {
    const manifest = JSON.parse(await readFile(path.join("packages", directory, "package.json"), "utf8"));
    if (!manifest.name.startsWith(`${config.packageScope}/`)) {
      throw new Error(`${manifest.name} does not use configured scope ${config.packageScope}`);
    }
    run(pnpm, ["--filter", manifest.name, "pack", "--pack-destination", destination]);
    releasePackages.push({ name: manifest.name, directory, version: manifest.version });
  }

  const tarballs = await readdir(destination);
  for (const packageInfo of releasePackages) {
    const fragment = packageInfo.name.replace(`${config.packageScope}/`, `${config.packageScope.slice(1)}-`);
    const tarball = tarballs.find((candidate) => candidate.startsWith(fragment) && candidate.endsWith(".tgz"));
    if (!tarball) throw new Error(`Missing release tarball for ${packageInfo.name}`);
    packageInfo.tarballPath = path.join(destination, tarball);
  }

  await publishPackageGroup({
    releasePackages,
    registry: config.registry,
    dryRun,
    execute,
    compareExistingPackage,
  });
} finally {
  await rm(destination, { recursive: true, force: true });
}
