import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import process from "node:process";

const packages = [
  { name: "@jeremie/chat-core", directory: "chat-core" },
  { name: "@jeremie/chat-ai-sdk", directory: "chat-ai-sdk" },
  { name: "@jeremie/chat-http", directory: "chat-http" },
  { name: "@jeremie/chat-hono", directory: "chat-hono" },
  { name: "@jeremie/chat-client", directory: "chat-client" },
];
const registry = "http://host.tailnet.example:3000/api/packages/jeremiealcaraz/npm/";
const pnpm = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const destination = await mkdtemp(path.join(tmpdir(), "ai-chat-sdk-release-"));
const dryRun = process.env.RELEASE_DRY_RUN === "1";

function execute(command, args, options = {}) {
  return spawnSync(command, args, {
    stdio: options.capture ? "pipe" : "inherit",
    encoding: options.capture ? "utf8" : undefined,
    env: process.env,
  });
}

function run(command, args) {
  const result = execute(command, args);
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function capturePublishedIntegrity(packageName, version) {
  const result = execute(npm, [
    "view",
    `${packageName}@${version}`,
    "dist.integrity",
    "--registry",
    registry,
  ], { capture: true });
  if (result.status !== 0) return undefined;
  return result.stdout.trim();
}

try {
  const releasePackages = [];
  for (const packageInfo of packages) {
    run(pnpm, ["--filter", packageInfo.name, "pack", "--pack-destination", destination]);
    const manifest = JSON.parse(await readFile(path.join("packages", packageInfo.directory, "package.json"), "utf8"));
    releasePackages.push({ ...packageInfo, version: manifest.version });
  }

  const tarballs = await readdir(destination);
  for (const packageInfo of releasePackages) {
    const fragment = packageInfo.name.replace("@jeremie/", "jeremie-");
    const tarball = tarballs.find((candidate) => candidate.startsWith(fragment) && candidate.endsWith(".tgz"));
    if (!tarball) throw new Error(`Missing release tarball for ${packageInfo.name}`);
    const tarballPath = path.join(destination, tarball);

    if (dryRun) {
      run(npm, ["publish", tarballPath, "--registry", registry, "--tag", "release-dry-run", "--dry-run"]);
      continue;
    }

    const localIntegrity = `sha512-${createHash("sha512").update(await readFile(tarballPath)).digest("base64")}`;
    const publishedIntegrity = capturePublishedIntegrity(packageInfo.name, packageInfo.version);
    if (publishedIntegrity) {
      if (publishedIntegrity !== localIntegrity) {
        throw new Error(`${packageInfo.name}@${packageInfo.version} already exists with different contents`);
      }
      console.log(`✓ ${packageInfo.name}@${packageInfo.version} already exists with matching integrity`);
      continue;
    }

    const stagingTag = `release-${packageInfo.version.replaceAll(".", "-")}`;
    run(npm, ["publish", tarballPath, "--registry", registry, "--tag", stagingTag]);
  }

  if (!dryRun) {
    // Move the public tag only after every immutable package version exists.
    for (const packageInfo of releasePackages) {
      run(npm, [
        "dist-tag",
        "add",
        `${packageInfo.name}@${packageInfo.version}`,
        "latest",
        "--registry",
        registry,
      ]);
    }
  }
} finally {
  await rm(destination, { recursive: true, force: true });
}
