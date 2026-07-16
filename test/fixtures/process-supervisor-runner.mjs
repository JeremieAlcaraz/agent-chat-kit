import { superviseProcesses } from "../../scripts/process-supervisor.mjs";

const [mode, firstPath, secondPath] = process.argv.slice(2);
const childTree = (path, stubborn = false) => ({
  command: process.execPath,
  args: [
    new URL("./process-tree-child.mjs", import.meta.url).pathname,
    path,
    ...(stubborn ? ["stubborn"] : []),
  ],
});

const commands = mode === "failure"
  ? [
      { command: process.execPath, args: ["-e", "setTimeout(() => process.exit(7), 500)"] },
      childTree(firstPath),
    ]
  : mode === "stubborn"
    ? [childTree(firstPath, true), childTree(secondPath)]
    : [childTree(firstPath), childTree(secondPath)];

const supervisor = superviseProcesses(commands, { stdio: "ignore", graceMs: 500 });
process.exit(await supervisor.completion);
