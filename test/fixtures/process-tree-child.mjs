import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";

const outputPath = process.argv[2];
const stubborn = process.argv[3] === "stubborn";
const childScript = stubborn
  ? "process.on('SIGTERM', () => {}); process.on('SIGINT', () => {}); setInterval(() => {}, 1000)"
  : "setInterval(() => {}, 1000)";
const child = spawn(process.execPath, ["-e", childScript], {
  stdio: "ignore",
});

writeFileSync(outputPath, JSON.stringify({ parentPid: process.pid, childPid: child.pid }));
setInterval(() => {}, 1000);
