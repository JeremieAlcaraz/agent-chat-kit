import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const defaults = JSON.parse(readFileSync(resolve("config/release.json"), "utf8"));

function normalizeBaseUrl(value, fieldName) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error(`${fieldName} must use http or https.`);
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error(`${fieldName} must not contain credentials, query parameters, or fragments.`);
  }
  return url.toString().replace(/\/$/u, "");
}

function validateCoordinate(value, fieldName) {
  if (!/^[A-Za-z0-9._-]+$/u.test(value)) {
    throw new Error(`${fieldName} contains unsupported characters.`);
  }
  return value;
}

export function loadReleaseConfig(environment = process.env) {
  const giteaBaseUrl = normalizeBaseUrl(
    environment.GITEA_BASE_URL ?? defaults.giteaBaseUrl,
    "GITEA_BASE_URL",
  );
  const owner = validateCoordinate(
    environment.GITEA_PACKAGE_OWNER ?? defaults.owner,
    "GITEA_PACKAGE_OWNER",
  );
  const repository = validateCoordinate(
    environment.GITEA_REPOSITORY_NAME ?? defaults.repository,
    "GITEA_REPOSITORY_NAME",
  );
  const packageScope = defaults.packageScope;
  if (!/^@[a-z0-9][a-z0-9._-]*$/u.test(packageScope)) {
    throw new Error("GITEA_PACKAGE_SCOPE must be a valid lowercase npm scope.");
  }
  const registry = normalizeBaseUrl(
    environment.GITEA_REGISTRY_URL ?? `${giteaBaseUrl}/api/packages/${owner}/npm/`,
    "GITEA_REGISTRY_URL",
  ) + "/";
  const registryUrl = new URL(registry);

  return Object.freeze({
    giteaBaseUrl,
    owner,
    repository,
    packageScope,
    registry,
    npmAuthKey: `//${registryUrl.host}${registryUrl.pathname}:_authToken`,
    repositoryUrl: `${giteaBaseUrl}/${owner}/${repository}`,
    repositoryGitUrl: `${giteaBaseUrl}/${owner}/${repository}.git`,
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const config = loadReleaseConfig();
  const key = process.argv[2];
  if (!key || !(key in config)) throw new Error("Provide a release config key to print.");
  console.log(config[key]);
}
