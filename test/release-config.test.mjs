import assert from "node:assert/strict";
import test from "node:test";
import { loadReleaseConfig } from "../scripts/release-config.mjs";

test("loads canonical release coordinates", () => {
  const config = loadReleaseConfig({});
  assert.equal(config.owner, "jeremiealcaraz");
  assert.equal(config.registry, "http://host.tailnet.example:3000/api/packages/jeremiealcaraz/npm/");
  assert.equal(config.npmAuthKey, "//host.tailnet.example:3000/api/packages/jeremiealcaraz/npm/:_authToken");
});

test("supports a complete registry host migration through environment overrides", () => {
  const config = loadReleaseConfig({
    GITEA_BASE_URL: "https://code.example.test/",
    GITEA_PACKAGE_OWNER: "platform-team",
    GITEA_REPOSITORY_NAME: "portable-chat",
  });
  assert.equal(config.registry, "https://code.example.test/api/packages/platform-team/npm/");
  assert.equal(config.repositoryGitUrl, "https://code.example.test/platform-team/portable-chat.git");
  assert.equal(config.packageScope, "@jeremie");
});

test("supports an independent package registry override", () => {
  const config = loadReleaseConfig({
    GITEA_REGISTRY_URL: "https://packages.example.test/npm",
  });
  assert.equal(config.registry, "https://packages.example.test/npm/");
  assert.equal(config.npmAuthKey, "//packages.example.test/npm/:_authToken");
});

test("rejects credentials and unsafe coordinates", () => {
  assert.throws(
    () => loadReleaseConfig({ GITEA_BASE_URL: "https://token@example.test" }),
    /must not contain credentials/,
  );
  assert.throws(
    () => loadReleaseConfig({ GITEA_PACKAGE_OWNER: "../../owner" }),
    /unsupported characters/,
  );
});
