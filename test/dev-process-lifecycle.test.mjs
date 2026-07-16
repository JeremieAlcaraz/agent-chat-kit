import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const runner = new URL("./fixtures/process-supervisor-runner.mjs", import.meta.url).pathname;

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code !== "ESRCH";
  }
}

async function waitForFile(path, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      return JSON.parse(await readFile(path, "utf8"));
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }
  throw new Error(`Timed out waiting for ${path}`);
}

async function waitUntilDead(pids, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (pids.every((pid) => !isAlive(pid))) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.fail(`Processes still alive: ${pids.filter(isAlive).join(", ")}`);
}

function waitForExit(child) {
  return new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code, signal) => resolve({ code, signal }));
  });
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  test(`kills complete child process trees on ${signal}`, async () => {
    const directory = await mkdtemp(join(tmpdir(), "chat-supervisor-"));
    const firstPath = join(directory, "first.json");
    const secondPath = join(directory, "second.json");
    const supervisor = spawn(process.execPath, [runner, "signals", firstPath, secondPath], {
      stdio: "ignore",
    });

    try {
      const first = await waitForFile(firstPath);
      const second = await waitForFile(secondPath);
      const descendantPids = [
        first.parentPid,
        first.childPid,
        second.parentPid,
        second.childPid,
      ];
      assert.ok(descendantPids.every(isAlive));

      supervisor.kill(signal);
      await waitForExit(supervisor);
      await waitUntilDead(descendantPids);
    } finally {
      if (isAlive(supervisor.pid)) supervisor.kill("SIGKILL");
      await rm(directory, { recursive: true, force: true });
    }
  });
}

test("kills descendants that ignore graceful shutdown signals", async () => {
  const directory = await mkdtemp(join(tmpdir(), "chat-supervisor-stubborn-"));
  const firstPath = join(directory, "stubborn.json");
  const secondPath = join(directory, "normal.json");
  const supervisor = spawn(process.execPath, [runner, "stubborn", firstPath, secondPath], {
    stdio: "ignore",
  });

  try {
    const first = await waitForFile(firstPath);
    const second = await waitForFile(secondPath);
    const descendantPids = [first.parentPid, first.childPid, second.parentPid, second.childPid];
    supervisor.kill("SIGTERM");
    await waitForExit(supervisor);
    await waitUntilDead(descendantPids);
  } finally {
    if (isAlive(supervisor.pid)) supervisor.kill("SIGKILL");
    await rm(directory, { recursive: true, force: true });
  }
});

test("one failed child terminates its siblings and preserves the exit code", async () => {
  const directory = await mkdtemp(join(tmpdir(), "chat-supervisor-failure-"));
  const childPath = join(directory, "child.json");
  const supervisor = spawn(process.execPath, [runner, "failure", childPath, "unused"], {
    stdio: "ignore",
  });

  try {
    const child = await waitForFile(childPath);
    const result = await waitForExit(supervisor);
    assert.equal(result.code, 7);
    await waitUntilDead([child.parentPid, child.childPid]);
  } finally {
    if (isAlive(supervisor.pid)) supervisor.kill("SIGKILL");
    await rm(directory, { recursive: true, force: true });
  }
});
