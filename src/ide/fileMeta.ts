/*
 * Shared file metadata for the IDE: extension colours (explorer, tabs) and
 * short language labels (status bar). Kept in one place so the tree, the tab
 * strip and the status bar never disagree about what a file is.
 */

const EXT_COLOR: Record<string, string> = {
  ts: "#3178c6",
  mts: "#3178c6",
  cts: "#3178c6",
  tsx: "#3178c6",
  js: "#e8c832",
  mjs: "#e8c832",
  cjs: "#e8c832",
  jsx: "#e8c832",
  json: "#a3a3a3",
  jsonc: "#a3a3a3",
  css: "#38bdf8",
  scss: "#f06292",
  less: "#1d365d",
  html: "#e34f26",
  htm: "#e34f26",
  md: "#9ca3af",
  markdown: "#9ca3af",
  py: "#3776ab",
  rs: "#dea584",
  go: "#00add8",
  c: "#659ad2",
  h: "#659ad2",
  cpp: "#659ad2",
  hpp: "#659ad2",
  cs: "#68217a",
  java: "#e76f00",
  sh: "#4eaa25",
  bash: "#4eaa25",
  zsh: "#4eaa25",
  yaml: "#cb171e",
  yml: "#cb171e",
  toml: "#9c4221",
  svg: "#ffb13b",
  png: "#a855f7",
  jpg: "#a855f7",
  jpeg: "#a855f7",
  gif: "#a855f7",
  webp: "#a855f7",
  ico: "#a855f7",
  xml: "#f97316",
  sql: "#e38c00",
  lock: "#6b7280",
};

const EXT_LANGUAGE: Record<string, string> = {
  ts: "TypeScript",
  mts: "TypeScript",
  cts: "TypeScript",
  tsx: "TypeScript React",
  js: "JavaScript",
  mjs: "JavaScript",
  cjs: "JavaScript",
  jsx: "JavaScript React",
  json: "JSON",
  jsonc: "JSON with Comments",
  css: "CSS",
  scss: "SCSS",
  less: "Less",
  html: "HTML",
  htm: "HTML",
  md: "Markdown",
  markdown: "Markdown",
  py: "Python",
  rs: "Rust",
  go: "Go",
  c: "C",
  h: "C",
  cpp: "C++",
  hpp: "C++",
  cs: "C#",
  java: "Java",
  sh: "Shell Script",
  bash: "Shell Script",
  zsh: "Shell Script",
  yaml: "YAML",
  yml: "YAML",
  toml: "TOML",
  svg: "SVG",
  xml: "XML",
  sql: "SQL",
  php: "PHP",
  rb: "Ruby",
  swift: "Swift",
  kt: "Kotlin",
  lua: "Lua",
  dart: "Dart",
};

export function extOf(name: string): string {
  const lower = name.toLowerCase();
  return lower.includes(".") ? lower.split(".").pop() ?? "" : "";
}

/** Join a directory and a child name with the separator the path already uses. */
export function joinPath(dir: string, name: string): string {
  const sep = dir.includes("\\") && !dir.includes("/") ? "\\" : "/";
  return dir.endsWith(sep) ? `${dir}${name}` : `${dir}${sep}${name}`;
}

export function fileColor(name: string): string {
  const lower = name.toLowerCase();
  if (lower === ".gitignore" || lower.startsWith(".env")) return "#9ca3af";
  return EXT_COLOR[extOf(lower)] ?? "#8b8b8b";
}

export function languageLabel(path: string): string {
  const name = path.split(/[\\/]/).pop() ?? path;
  if (name.toLowerCase() === "dockerfile") return "Dockerfile";
  return EXT_LANGUAGE[extOf(name)] ?? "Plain Text";
}
