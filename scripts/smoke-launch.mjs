// Launch the unpacked desktop bundle with --smoke-test so CI proves the
// packaged app actually starts on Linux, macOS and Windows.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { spawn } from "node:child_process";

const platform = process.platform;
const release = join(process.cwd(), "release");

const executableNames =
  platform === "win32" ? ["Struct.exe", "struct.exe"] : ["Struct", "struct"];

function findExecutable(dir) {
  if (!existsSync(dir)) return null;
  for (const name of executableNames) {
    const candidate = join(dir, name);
    if (existsSync(candidate)) return candidate;
  }
  // Some builds nest the executable one level deeper.
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    for (const name of executableNames) {
      const candidate = join(dir, entry.name, name);
      if (existsSync(candidate)) return candidate;
    }
  }
  return null;
}

function findAppBundle(dir, depth = 0) {
  if (!existsSync(dir) || depth > 2) return null;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (entry.name.endsWith(".app")) return join(dir, entry.name);
    const nested = findAppBundle(join(dir, entry.name), depth + 1);
    if (nested) return nested;
  }
  return null;
}

let target = null;
if (platform === "win32") {
  target = findExecutable(join(release, "win-unpacked"));
} else if (platform === "darwin") {
  const appBundle = findAppBundle(release);
  if (appBundle) target = findExecutable(join(appBundle, "Contents", "MacOS"));
} else {
  target = findExecutable(join(release, "linux-unpacked"));
}

if (!target) {
  console.error("smoke: no unpacked executable found (did the build run?)");
  process.exit(1);
}

const needsXvfb = platform === "linux" && !process.env.DISPLAY;
const command = needsXvfb ? "xvfb-run" : target;
const extra = platform === "linux" && process.env.CI ? ["--no-sandbox"] : [];
const args = needsXvfb
  ? ["-a", target, "--smoke-test", ...extra]
  : ["--smoke-test", ...extra];

console.log(`smoke: launching ${target}`);
const child = spawn(command, args, { stdio: "inherit", env: { ...process.env } });
const timer = setTimeout(() => {
  console.error("smoke: timed out");
  child.kill("SIGKILL");
  process.exit(1);
}, 120_000);

child.on("exit", (code, signal) => {
  clearTimeout(timer);
  console.log(`smoke: exited with ${code ?? signal}`);
  process.exit(code === 0 ? 0 : 1);
});
