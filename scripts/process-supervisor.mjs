import { spawn, spawnSync } from "node:child_process";

const signalExitCodes = { SIGINT: 130, SIGTERM: 143 };

function signalProcessTree(child, signal) {
  if (!child.pid) return;

  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(child.pid), "/t", signal === "SIGKILL" ? "/f" : ""].filter(Boolean), {
      stdio: "ignore",
    });
    return;
  }

  try {
    process.kill(-child.pid, signal);
  } catch (error) {
    if (error?.code !== "ESRCH") child.kill(signal);
  }
}

export function superviseProcesses(commands, options = {}) {
  const { graceMs = 3000, handleSignals = true, stdio = "inherit" } = options;
  const children = commands.map(({ command, args = [], env }) =>
    spawn(command, args, {
      detached: process.platform !== "win32",
      env: { ...process.env, ...env },
      stdio,
    }),
  );

  let shuttingDown = false;
  let resolveCompletion;
  const completion = new Promise((resolve) => {
    resolveCompletion = resolve;
  });

  const signalHandlers = new Map();
  const onProcessExit = () => {
    for (const child of children) signalProcessTree(child, "SIGKILL");
  };

  function removeProcessHandlers() {
    for (const [signal, handler] of signalHandlers) process.off(signal, handler);
    process.off("exit", onProcessExit);
  }

  function shutdown({ signal = "SIGTERM", exitCode = 0 } = {}) {
    if (shuttingDown) return completion;
    shuttingDown = true;

    for (const child of children) signalProcessTree(child, signal);
    const forceTimer = setTimeout(() => {
      for (const child of children) signalProcessTree(child, "SIGKILL");
    }, graceMs);
    forceTimer.unref();

    Promise.all(children.map((child) => new Promise((resolve) => {
      if (child.exitCode !== null || child.signalCode !== null) resolve();
      else child.once("exit", resolve);
    }))).then(() => {
      clearTimeout(forceTimer);
      // A wrapper may exit while one of its descendants ignores the graceful
      // signal. Kill each process group before declaring shutdown complete.
      for (const child of children) signalProcessTree(child, "SIGKILL");
      removeProcessHandlers();
      resolveCompletion(exitCode);
    });

    return completion;
  }

  if (handleSignals) {
    for (const signal of ["SIGINT", "SIGTERM"]) {
      const handler = () => shutdown({
        signal,
        exitCode: signalExitCodes[signal],
      });
      signalHandlers.set(signal, handler);
      process.on(signal, handler);
    }
    process.on("exit", onProcessExit);
  }

  for (const child of children) {
    child.once("error", () => shutdown({ exitCode: 1 }));
    child.once("exit", (code, signal) => {
      if (shuttingDown) return;
      shutdown({
        signal: "SIGTERM",
        exitCode: code ?? signalExitCodes[signal] ?? 1,
      });
    });
  }

  return { children, completion, shutdown };
}
