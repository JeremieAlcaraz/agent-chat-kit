import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";

const forbiddenPackages = [
  "ai",
  "@ai-sdk/",
  "hono",
  "react",
  "next",
  "astro",
  "mimifit",
  "pi-telegram-channel",
];

test("Pi adapter source has no UI, framework, product, or channel imports", async () => {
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
