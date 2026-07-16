import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import net from "node:net";
import test from "node:test";

const projectDirectory = process.cwd();

function commandExists(command) {
  return spawnSync("sh", ["-lc", `command -v ${command}`], { stdio: "ignore" }).status === 0;
}

function watcherPids() {
  if (process.platform === "win32") return [];
  const output = execFileSync("ps", ["-ax", "-o", "pid=,command="], { encoding: "utf8" });
  return output
    .split("\n")
    .filter((line) => line.includes(projectDirectory) && line.includes("tsc -p tsconfig.json --watch"))
    .map((line) => Number(line.trim().split(/\s+/, 1)[0]))
    .filter(Boolean);
}

function portIsOpen() {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: "127.0.0.1", port: 3201 });
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
  });
}

async function waitFor(predicate, description, timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out waiting for ${description}`);
}

function waitForExit(child) {
  return new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code, signal) => resolve({ code, signal }));
  });
}

async function verifyDevCommand(command, args) {
  const baselineWatchers = new Set(watcherPids());
  const child = spawn(command, args, {
    cwd: projectDirectory,
    detached: process.platform !== "win32",
    env: {
      ...process.env,
      CHAT_DEV_SKIP_OPEN: "1",
      PC_DISABLE_TUI: "1",
    },
    stdio: "ignore",
  });

  try {
    await waitFor(portIsOpen, `${command} to listen on port 3201`);
    if (process.platform === "win32") child.kill("SIGTERM");
    else process.kill(-child.pid, "SIGTERM");
    await waitForExit(child);
    await waitFor(async () => !(await portIsOpen()), "port 3201 to be released", 10000);
    await waitFor(
      () => watcherPids().every((pid) => baselineWatchers.has(pid)),
      "package watchers to terminate",
      10000,
    );
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      if (process.platform === "win32") child.kill("SIGKILL");
      else {
        try { process.kill(-child.pid, "SIGKILL"); } catch {}
      }
    }
  }
}

if (process.platform !== "win32") {
  test("pnpm dev releases its server and watchers on shutdown", { timeout: 90000 }, async (context) => {
    if (await portIsOpen()) {
      if (process.env.CI) assert.fail("port 3201 is unexpectedly occupied in CI");
      context.skip("port 3201 is already used by a developer session");
      return;
    }
    await verifyDevCommand("pnpm", ["dev"]);
  });

  test("just dev releases its server and watchers on shutdown", {
    timeout: 90000,
    skip: !commandExists("just") || !commandExists("process-compose"),
  }, async (context) => {
    if (await portIsOpen()) {
      if (process.env.CI) assert.fail("port 3201 is unexpectedly occupied in CI");
      context.skip("port 3201 is already used by a developer session");
      return;
    }
    await verifyDevCommand("just", ["dev"]);
  });
}
