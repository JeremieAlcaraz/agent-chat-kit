import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";

const forbiddenPackages = [
  "next",
  "react",
  "astro",
  "hono",
  "ai",
  "@ai-sdk/",
  "@earendil-works/pi-",
  "@mariozechner/pi-",
];

test("core source has no framework or AI SDK imports", async () => {
  const sourceDirectory = new URL("../src/", import.meta.url);
  const files = (await readdir(sourceDirectory)).filter((file) => file.endsWith(".ts"));

  for (const file of files) {
    const source = await readFile(new URL(file, sourceDirectory), "utf8");
    for (const dependency of forbiddenPackages) {
      assert.equal(
        source.includes(`from \"${dependency}`) || source.includes(`from '${dependency}`),
        false,
        `${file} must not import ${dependency}`,
      );
    }
  }
});
