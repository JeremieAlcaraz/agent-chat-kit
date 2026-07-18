import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

export class RegistryLookupError extends Error {
  constructor(packageName, result) {
    const reason = result.signal
      ? `terminated by ${result.signal}`
      : `exited with status ${result.status ?? "unknown"}`;
    super(`Registry lookup for ${packageName} ${reason}.`);
    this.name = new.target.name;
    this.packageName = packageName;
    this.status = result.status;
    this.signal = result.signal;
  }
}

export function classifyIntegrityLookup(packageName, result) {
  if (result.status === 0) {
    const integrity = result.stdout?.trim();
    if (!integrity) throw new RegistryLookupError(packageName, result);
    return { kind: "found", integrity };
  }
  const output = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
  if (/\bE404\b|\b404\s+(?:Not Found|NotFound)\b/iu.test(output)) {
    return { kind: "missing" };
  }
  throw new RegistryLookupError(packageName, result);
}

function assertCommand(packageName, action, result) {
  if (result.status !== 0) {
    const reason = result.signal
      ? `terminated by ${result.signal}`
      : `exited with status ${result.status ?? "unknown"}`;
    throw new Error(`${action} for ${packageName} ${reason}.`);
  }
}

export async function publishPackageGroup({
  releasePackages,
  registry,
  dryRun,
  execute,
  readTarball = readFile,
  compareExistingPackage,
}) {
  for (const packageInfo of releasePackages) {
    if (dryRun) {
      const result = execute("npm", [
        "pack",
        packageInfo.tarballPath,
        "--dry-run",
        "--ignore-scripts",
      ]);
      assertCommand(packageInfo.name, "dry-run package validation", result);
      continue;
    }

    const localIntegrity = `sha512-${createHash("sha512")
      .update(await readTarball(packageInfo.tarballPath))
      .digest("base64")}`;
    const lookupResult = execute("npm", [
      "view",
      `${packageInfo.name}@${packageInfo.version}`,
      "dist.integrity",
      "--registry",
      registry,
    ], { capture: true });
    const lookup = classifyIntegrityLookup(packageInfo.name, lookupResult);
    if (lookup.kind === "found") {
      if (lookup.integrity !== localIntegrity) {
        const semanticallyEqual = await compareExistingPackage?.(packageInfo);
        if (!semanticallyEqual) {
          throw new Error(`${packageInfo.name}@${packageInfo.version} already exists with different contents`);
        }
      }
      continue;
    }

    const stagingTag = `release-${packageInfo.version.replaceAll(".", "-")}`;
    const publishResult = execute("npm", [
      "publish",
      packageInfo.tarballPath,
      "--registry",
      registry,
      "--tag",
      stagingTag,
    ]);
    assertCommand(packageInfo.name, "publication", publishResult);
  }

  if (dryRun) return;

  // Promote only after all immutable versions are confirmed or published.
  for (const packageInfo of releasePackages) {
    const tagResult = execute("npm", [
      "dist-tag",
      "add",
      `${packageInfo.name}@${packageInfo.version}`,
      "latest",
      "--registry",
      registry,
    ]);
    assertCommand(packageInfo.name, "latest tag promotion", tagResult);
  }
}
