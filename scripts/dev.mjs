import { superviseProcesses } from "./process-supervisor.mjs";

const supervisor = superviseProcesses([
  {
    command: "pnpm",
    args: ["--parallel", "--filter", "./packages/**", "dev"],
  },
  {
    command: "pnpm",
    args: ["exec", "next", "dev", "-p", "3201"],
  },
]);

const exitCode = await supervisor.completion;
process.exit(exitCode);
