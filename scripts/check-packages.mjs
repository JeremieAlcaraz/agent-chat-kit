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

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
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
    "package/README.md",
    "package/dist/contracts.d.ts",
    "package/dist/contracts.d.ts.map",
    "package/dist/contracts.js",
    "package/dist/contracts.js.map",
    "package/dist/errors.d.ts",
    "package/dist/errors.d.ts.map",
    "package/dist/errors.js",
    "package/dist/errors.js.map",
    "package/dist/index.d.ts",
    "package/dist/index.d.ts.map",
    "package/dist/index.js",
    "package/dist/index.js.map",
    "package/dist/runtime.d.ts",
    "package/dist/runtime.d.ts.map",
    "package/dist/runtime.js",
    "package/dist/runtime.js.map",
    "package/package.json",
  ],
  "@jeremie/chat-ai-sdk": [
    "package/README.md",
    "package/dist/index.d.ts",
    "package/dist/index.d.ts.map",
    "package/dist/index.js",
    "package/dist/index.js.map",
    "package/dist/runtime.d.ts",
    "package/dist/runtime.d.ts.map",
    "package/dist/runtime.js",
    "package/dist/runtime.js.map",
    "package/package.json",
  ],
  "@jeremie/chat-http": [
    "package/README.md",
    "package/dist/errors.d.ts",
    "package/dist/errors.d.ts.map",
    "package/dist/errors.js",
    "package/dist/errors.js.map",
    "package/dist/handler.d.ts",
    "package/dist/handler.d.ts.map",
    "package/dist/handler.js",
    "package/dist/handler.js.map",
    "package/dist/index.d.ts",
    "package/dist/index.d.ts.map",
    "package/dist/index.js",
    "package/dist/index.js.map",
    "package/package.json",
  ],
  "@jeremie/chat-hono": [
    "package/README.md",
    "package/dist/index.d.ts",
    "package/dist/index.d.ts.map",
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
  for (const packageDirectory of ["chat-core", "chat-ai-sdk", "chat-http", "chat-hono"]) {
    const dist = join(root, "packages", packageDirectory, "dist");
    await mkdir(dist, { recursive: true });
    await writeFile(join(dist, "stale-file-that-must-not-ship.js"), "throw new Error('stale');\n");
  }

  run(pnpm, ["--filter", "@jeremie/chat-core", "pack", "--pack-destination", artifacts]);
  run(pnpm, ["--filter", "@jeremie/chat-ai-sdk", "pack", "--pack-destination", artifacts]);
  run(pnpm, ["--filter", "@jeremie/chat-http", "pack", "--pack-destination", artifacts]);
  run(pnpm, ["--filter", "@jeremie/chat-hono", "pack", "--pack-destination", artifacts]);

  const coreTarball = await findTarball("chat-core");
  const aiSdkTarball = await findTarball("chat-ai-sdk");
  const httpTarball = await findTarball("chat-http");
  const honoTarball = await findTarball("chat-hono");
  const coreManifest = await inspectTarball(coreTarball, "@jeremie/chat-core");
  const aiSdkManifest = await inspectTarball(aiSdkTarball, "@jeremie/chat-ai-sdk");
  const httpManifest = await inspectTarball(httpTarball, "@jeremie/chat-http");
  const honoManifest = await inspectTarball(honoTarball, "@jeremie/chat-hono");

  if (aiSdkManifest.dependencies?.["@jeremie/chat-core"] !== coreManifest.version) {
    throw new Error("chat-ai-sdk does not depend on the packed chat-core version");
  }
  if (httpManifest.dependencies?.["@jeremie/chat-core"] !== coreManifest.version) {
    throw new Error("chat-http does not depend on the packed chat-core version");
  }
  if (honoManifest.dependencies?.["@jeremie/chat-http"] !== httpManifest.version) {
    throw new Error("chat-hono does not depend on the packed chat-http version");
  }

  await cp(fixture, consumer, { recursive: true });
  const templatePath = join(consumer, "package.template.json");
  const manifest = JSON.parse(await readFile(templatePath, "utf8"));
  const localCore = `file:${coreTarball.replaceAll("\\", "/")}`;
  const localHttp = `file:${httpTarball.replaceAll("\\", "/")}`;
  manifest.dependencies["@jeremie/chat-core"] = localCore;
  manifest.dependencies["@jeremie/chat-ai-sdk"] = `file:${aiSdkTarball.replaceAll("\\", "/")}`;
  manifest.dependencies["@jeremie/chat-http"] = localHttp;
  manifest.dependencies["@jeremie/chat-hono"] = `file:${honoTarball.replaceAll("\\", "/")}`;
  await writeFile(join(consumer, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  // The packed AI SDK correctly references the publishable core version.
  // Until both packages exist in a registry, force that transitive dependency
  // to the exact local tarball under test. pnpm 11 reads overrides here.
  await writeFile(
    join(consumer, "pnpm-workspace.yaml"),
    `packages:\n  - "."\n\noverrides:\n  "@jeremie/chat-core": "${localCore}"\n  "@jeremie/chat-http": "${localHttp}"\n`,
  );
  await rm(templatePath);

  console.log("\nConsumer fixture copied to:");
  console.log(consumer);
  console.log("It now depends only on the generated package tarballs.");

  run(pnpm, ["install", "--no-frozen-lockfile"], consumer);
  run(pnpm, ["run", "check"], consumer);
  run(pnpm, ["run", "start"], consumer);

  console.log("\n✓ Packaged external consumer validation passed");
  if (keep) console.log(`Kept temporary consumer at ${consumer}`);
} finally {
  if (!keep) await rm(workspace, { recursive: true, force: true });
}
