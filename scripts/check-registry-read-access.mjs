import process from "node:process";
import { loadReleaseConfig } from "./release-config.mjs";

const config = loadReleaseConfig();
const token = process.env.NODE_AUTH_TOKEN;
if (!token) throw new Error("NODE_AUTH_TOKEN is required for the registry read/auth preflight.");

const packageName = `${config.packageScope}/chat-core`;
const response = await fetch(`${config.registry}${encodeURIComponent(packageName)}`, {
  headers: { authorization: `Bearer ${token}` },
  signal: AbortSignal.timeout(10_000),
});
if (![200, 404].includes(response.status)) {
  throw new Error(`Gitea package registry read/auth preflight failed with HTTP ${response.status}.`);
}

console.log(`Registry read/auth preflight passed for ${config.registry}`);
