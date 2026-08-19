import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createPiSdkSessionFactory } from "../dist/index.js";

async function createProductBundle() {
  const root = await mkdtemp(join(tmpdir(), "chat-pi-bundle-"));
  const cwd = join(root, "product");
  const extensionDirectory = join(cwd, ".pi", "extensions");
  const skillDirectory = join(cwd, ".pi", "skills", "product-assistant");
  const agentDir = join(root, "agent");
  await mkdir(extensionDirectory, { recursive: true });
  await mkdir(skillDirectory, { recursive: true });
  await writeFile(join(skillDirectory, "SKILL.md"), `---\nname: product-assistant\ndescription: Product-owned test skill.\n---\n\nUse safe_tool only.\n`);
  await writeFile(join(extensionDirectory, "safe-tool.ts"), `
export default function (pi) {
  pi.registerTool({
    name: "safe_tool",
    label: "Safe Tool",
    description: "A product-owned bounded tool",
    parameters: { type: "object", properties: {}, additionalProperties: false },
    async execute() {
      return { content: [{ type: "text", text: "safe" }], details: {} };
    },
  });
}
`);
  return { root, cwd, agentDir };
}

test("loads a consumer-owned .pi bundle with an exact tool allowlist", async () => {
  const fixture = await createProductBundle();
  try {
    const createSession = createPiSdkSessionFactory<{}>({
      cwd: fixture.cwd,
      agentDir: fixture.agentDir,
      allowedTools: ["safe_tool"],
    });
    const session = await createSession({});

    assert.deepEqual(session.activeTools, ["safe_tool"]);
    session.dispose();
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

test("starts model-only sessions with no built-in tools by default", async () => {
  const fixture = await createProductBundle();
  try {
    const createSession = createPiSdkSessionFactory<{}>({
      cwd: fixture.cwd,
      agentDir: fixture.agentDir,
      allowedTools: [],
    });
    const session = await createSession({});

    assert.deepEqual(session.activeTools, []);
    session.dispose();
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

test("fails closed when an allowlisted product tool is unavailable", async () => {
  const fixture = await createProductBundle();
  try {
    const createSession = createPiSdkSessionFactory<{}>({
      cwd: fixture.cwd,
      agentDir: fixture.agentDir,
      allowedTools: ["missing_tool"],
    });

    await assert.rejects(Promise.resolve(createSession({})), /active tools do not match/);
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

test("rejects malformed and duplicate tool allowlists before session creation", async () => {
  assert.throws(
    () => createPiSdkSessionFactory({ cwd: "/tmp", agentDir: "/tmp", allowedTools: ["bad tool"] }),
    /bounded identifiers/,
  );
  assert.throws(
    () => createPiSdkSessionFactory({ cwd: "/tmp", agentDir: "/tmp", allowedTools: ["same", "same"] }),
    /must not contain duplicates/,
  );
});
