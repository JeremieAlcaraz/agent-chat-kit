import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  RegistryLookupError,
  classifyIntegrityLookup,
  publishPackageGroup,
} from "../scripts/lib/package-publisher.mjs";

function commandResult(status, stdout = "", stderr = "", signal = null) {
  return { status, stdout, stderr, signal };
}

function integrity(content) {
  return `sha512-${createHash("sha512").update(content).digest("base64")}`;
}

async function fixturePackages() {
  const directory = await mkdtemp(path.join(tmpdir(), "publisher-test-"));
  const first = path.join(directory, "first.tgz");
  const second = path.join(directory, "second.tgz");
  await writeFile(first, "first package");
  await writeFile(second, "second package");
  return {
    directory,
    packages: [
      { name: "@jeremie/first", version: "0.2.0", tarballPath: first },
      { name: "@jeremie/second", version: "0.2.0", tarballPath: second },
    ],
  };
}

test("classifies only registry 404 responses as missing", () => {
  assert.deepEqual(
    classifyIntegrityLookup("@jeremie/test", commandResult(1, "", "npm error code E404")),
    { kind: "missing" },
  );
  for (const result of [
    commandResult(1, "", "npm error code E401"),
    commandResult(1, "", "403 Forbidden"),
    commandResult(1, "", "500 Internal Server Error"),
    commandResult(null, "", "", "SIGTERM"),
  ]) {
    assert.throws(
      () => classifyIntegrityLookup("@jeremie/test", result),
      RegistryLookupError,
    );
  }
});

test("resumes matching versions, publishes missing packages, then promotes latest", async () => {
  const fixture = await fixturePackages();
  const calls = [];
  try {
    const execute = (_command, args) => {
      calls.push(args);
      if (args[0] === "view" && args[1].startsWith("@jeremie/first")) {
        return commandResult(0, integrity("first package"));
      }
      if (args[0] === "view") return commandResult(1, "", "npm error code E404");
      return commandResult(0);
    };
    await publishPackageGroup({
      releasePackages: fixture.packages,
      registry: "https://gitea.test/api/packages/user/npm/",
      dryRun: false,
      execute,
    });

    assert.equal(calls.some((args) => args[0] === "publish" && args[1].endsWith("first.tgz")), false);
    assert.equal(calls.some((args) => args[0] === "publish" && args[1].endsWith("second.tgz")), true);
    const firstTagIndex = calls.findIndex((args) => args[0] === "dist-tag");
    const publishIndex = calls.findIndex((args) => args[0] === "publish");
    assert.equal(firstTagIndex > publishIndex, true);
    assert.equal(calls.filter((args) => args[0] === "dist-tag").length, 2);
  } finally {
    await rm(fixture.directory, { recursive: true, force: true });
  }
});

test("accepts semantically identical packages when tarball metadata changes", async () => {
  const fixture = await fixturePackages();
  const calls = [];
  const compared = [];
  try {
    await publishPackageGroup({
      releasePackages: fixture.packages,
      registry: "https://gitea.test/api/packages/user/npm/",
      dryRun: false,
      execute: (_command, args) => {
        calls.push(args);
        if (args[0] === "view") return commandResult(0, "sha512-different-tar-metadata");
        return commandResult(0);
      },
      compareExistingPackage: async (packageInfo) => {
        compared.push(packageInfo.name);
        return true;
      },
    });
    assert.deepEqual(compared, ["@jeremie/first", "@jeremie/second"]);
    assert.equal(calls.some((args) => args[0] === "publish"), false);
    assert.equal(calls.filter((args) => args[0] === "dist-tag").length, 2);
  } finally {
    await rm(fixture.directory, { recursive: true, force: true });
  }
});

test("rejects integrity drift and leaves latest untouched", async () => {
  const fixture = await fixturePackages();
  const calls = [];
  try {
    await assert.rejects(
      publishPackageGroup({
        releasePackages: fixture.packages,
        registry: "https://gitea.test/api/packages/user/npm/",
        dryRun: false,
        execute: (_command, args) => {
          calls.push(args);
          return commandResult(0, "sha512-different");
        },
      }),
      /different contents/,
    );
    assert.equal(calls.some((args) => args[0] === "dist-tag"), false);
  } finally {
    await rm(fixture.directory, { recursive: true, force: true });
  }
});

test("does not promote latest after a partial publication failure", async () => {
  const fixture = await fixturePackages();
  const calls = [];
  try {
    await assert.rejects(
      publishPackageGroup({
        releasePackages: fixture.packages,
        registry: "https://gitea.test/api/packages/user/npm/",
        dryRun: false,
        execute: (_command, args) => {
          calls.push(args);
          if (args[0] === "view") return commandResult(1, "", "npm error code E404");
          if (args[0] === "publish" && args[1].endsWith("second.tgz")) return commandResult(1);
          return commandResult(0);
        },
      }),
      /publication for @jeremie\/second exited with status 1/,
    );
    assert.equal(calls.some((args) => args[0] === "dist-tag"), false);
  } finally {
    await rm(fixture.directory, { recursive: true, force: true });
  }
});

test("a rerun repairs partial latest tag promotion", async () => {
  const fixture = await fixturePackages();
  const firstRunCalls = [];
  const secondRunCalls = [];
  try {
    await assert.rejects(
      publishPackageGroup({
        releasePackages: fixture.packages,
        registry: "https://gitea.test/api/packages/user/npm/",
        dryRun: false,
        execute: (_command, args) => {
          firstRunCalls.push(args);
          if (args[0] === "view") return commandResult(1, "", "npm error code E404");
          if (args[0] === "dist-tag" && args[2].startsWith("@jeremie/second")) {
            return commandResult(1);
          }
          return commandResult(0);
        },
      }),
      /latest tag promotion for @jeremie\/second exited with status 1/,
    );
    assert.equal(firstRunCalls.filter((args) => args[0] === "dist-tag").length, 2);

    await publishPackageGroup({
      releasePackages: fixture.packages,
      registry: "https://gitea.test/api/packages/user/npm/",
      dryRun: false,
      execute: (_command, args) => {
        secondRunCalls.push(args);
        if (args[0] === "view") {
          return commandResult(
            0,
            args[1].startsWith("@jeremie/first")
              ? integrity("first package")
              : integrity("second package"),
          );
        }
        return commandResult(0);
      },
    });
    assert.equal(secondRunCalls.some((args) => args[0] === "publish"), false);
    assert.equal(secondRunCalls.filter((args) => args[0] === "dist-tag").length, 2);
  } finally {
    await rm(fixture.directory, { recursive: true, force: true });
  }
});

test("dry-run performs no lookup or tag mutation", async () => {
  const fixture = await fixturePackages();
  const calls = [];
  try {
    await publishPackageGroup({
      releasePackages: fixture.packages,
      registry: "https://gitea.test/api/packages/user/npm/",
      dryRun: true,
      execute: (_command, args) => {
        calls.push(args);
        return commandResult(0);
      },
    });
    assert.deepEqual(calls.map((args) => args[0]), ["pack", "pack"]);
    assert.equal(calls.every((args) => args.includes("--dry-run")), true);
  } finally {
    await rm(fixture.directory, { recursive: true, force: true });
  }
});
