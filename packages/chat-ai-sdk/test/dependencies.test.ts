import assert from "node:assert/strict";
import test from "node:test";
import { readFile, readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

test("AI SDK edge encoder has no Pi, framework, product, or channel imports", async () => {
  const sourceDirectory = join(packageRoot, "src");
  const sourceFiles = (await readdir(sourceDirectory)).filter((file) => file.endsWith(".ts"));
  const forbidden = [
    "@earendil-works/pi-coding-agent",
    "hono",
    "react",
    "mimifit",
    "telegram",
  ];

  for (const file of sourceFiles) {
    const source = await readFile(join(sourceDirectory, file), "utf8");
    for (const dependency of forbidden) {
      assert.equal(
        source.includes(`from \"${dependency}`) || source.includes(`from '${dependency}`),
        false,
        `${file} imports forbidden boundary ${dependency}`,
      );
    }
  }
});
