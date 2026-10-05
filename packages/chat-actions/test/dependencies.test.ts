import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";

const forbidden = ["react", "next", "astro", "svelte", "hono", "ai", "@ai-sdk/", "@agent-native/", "drizzle", "prisma", "pocketbase", "better-sqlite3", "@earendil-works/pi-", "node:"];

test("actions source imports only chat-core or sibling modules", async () => {
  const directory = new URL("../src/", import.meta.url);
  for (const file of await readdir(directory)) {
    if (!file.endsWith(".ts")) continue;
    const source = await readFile(new URL(file, directory), "utf8");
    const imports = [...source.matchAll(/(?:from\s+|import\s*\()(["'])([^"']+)\1/g)].map((match) => match[2]);
    for (const value of imports) {
      assert.ok(value === "@jeremie/chat-core" || value.startsWith("./"), `${file}: unexpected import ${value}`);
      assert.ok(!forbidden.some((dependency) => value.startsWith(dependency)), `${file}: forbidden import ${value}`);
    }
  }
});

test("actions adds no framework, provider, schema-library or database runtime dependency", async () => {
  const manifest = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  assert.deepEqual(manifest.dependencies, { "@jeremie/chat-core": "workspace:*" });
  assert.equal(manifest.peerDependencies, undefined);
});
