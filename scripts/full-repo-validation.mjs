import { spawnSync } from "node:child_process";

const commands = [
  ["npm", ["run", "audit:100"]],
  ["npm", ["run", "verify"]],
  ["npm", ["run", "build"]],
  ["node", ["audit-all.cjs"]],
];

for (const [command, args] of commands) {
  console.log(`\n==> ${command} ${args.join(" ")}`);
  const result = spawnSync(command, args, { cwd: process.cwd(), stdio: "inherit", shell: process.platform === "win32" });
  if (result.status !== 0) {
    console.error(`\nFull repository validation stopped at: ${command} ${args.join(" ")}`);
    process.exit(result.status ?? 1);
  }
}

console.log("\nFull repository validation passed.");
