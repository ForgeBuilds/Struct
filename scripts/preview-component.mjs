#!/usr/bin/env node

import { spawn } from "node:child_process";
import { access, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const input = args.find((arg) => !arg.startsWith("-"));
const noOpen = args.includes("--no-open");
const help = args.includes("--help") || args.includes("-h");

if (!input || help) {
  console.log("Usage: npm run preview:component -- <component.tsx> [--no-open]");
  console.log("Creates a sibling *.preview.tsx when needed and opens it in preview:ui.");
  process.exit(help ? 0 : 1);
}

const componentPath = path.resolve(root, input);
const relativePath = path.relative(root, componentPath);
if (
  relativePath.startsWith("..") ||
  path.isAbsolute(relativePath) ||
  !/^(src|components)[/\\]/.test(relativePath)
) {
  throw new Error("Choose a component inside Neo's src/ or components/ directory.");
}

if (!/\.(tsx|jsx)$/.test(componentPath)) {
  throw new Error("The component must be a .tsx or .jsx file.");
}

await access(componentPath);
const previewPath = componentPath.replace(/\.(tsx|jsx)$/, ".preview.tsx");
try {
  await access(previewPath);
  console.log(`Keeping existing preview: ${path.relative(root, previewPath)}`);
} catch {
  const componentName = path.basename(componentPath).replace(/\.(tsx|jsx)$/, "");
  const previewName = `${componentName.charAt(0).toUpperCase()}${componentName.slice(1)}Preview`;
  let importPath = path.relative(path.dirname(previewPath), componentPath).replace(/\.(tsx|jsx)$/, "");
  if (!importPath.startsWith(".")) importPath = `./${importPath}`;
  const source = `import Component from ${JSON.stringify(importPath)};\n\nexport default function ${previewName}() {\n  return (\n    <div className="mx-auto w-full max-w-[430px]">\n      <div className="mb-2 text-[11px] text-[var(--text-muted)]">Live preview · ${path.relative(root, componentPath)}</div>\n      <div className="min-h-[420px] overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-base)] p-4">\n        <Component />\n      </div>\n    </div>\n  );\n}\n`;
  await writeFile(previewPath, source, { flag: "wx" });
  console.log(`Created preview: ${path.relative(root, previewPath)}`);
}

const previewName = path.basename(previewPath).replace(/\.preview\.tsx$/, "");
const viteBin = path.join(root, "node_modules", "vite", "bin", "vite.js");
const openPath = `/preview.html?c=${encodeURIComponent(previewName)}`;
const viteArgs = [viteBin];
if (!noOpen) viteArgs.push("--open", openPath);
if (noOpen) viteArgs.push("--host", "127.0.0.1");

const child = spawn(process.execPath, viteArgs, { cwd: root, stdio: "inherit" });
child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exitCode = code ?? 0;
});
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}
