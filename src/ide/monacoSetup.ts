/*
 * Monaco bootstrap for the Struct IDE window.
 *
 * The app runs both in Electron (file:// in production) and in a plain Vite
 * dev server, so workers are bundled by Vite via `?worker` imports instead of
 * loaded from a CDN. `MonacoEnvironment` is set once at module load; every
 * language service gets its own worker, everything else falls back to the
 * core editor worker.
 */
import * as monaco from "monaco-editor";
// monaco-editor@0.58 exports "./*" as "./esm/vs/*.js", so worker entry points
// are imported relative to esm/vs (no "esm/vs/" prefix).
import editorWorker from "monaco-editor/editor/editor.worker?worker";
import jsonWorker from "monaco-editor/language/json/json.worker?worker";
import cssWorker from "monaco-editor/language/css/css.worker?worker";
import htmlWorker from "monaco-editor/language/html/html.worker?worker";
import tsWorker from "monaco-editor/language/typescript/ts.worker?worker";

declare global {
  interface Window {
    MonacoEnvironment?: monaco.Environment;
  }
}

self.MonacoEnvironment = {
  getWorker(_moduleId: string, label: string) {
    if (label === "json") return new jsonWorker();
    if (label === "css" || label === "scss" || label === "less") return new cssWorker();
    if (label === "html" || label === "handlebars" || label === "razor") return new htmlWorker();
    if (label === "typescript" || label === "javascript") return new tsWorker();
    return new editorWorker();
  },
};

// Map a file path to a Monaco language id. Monaco ships all of its basic
// languages through the root import, so unknown extensions fall back to plain
// text instead of failing.
const LANGUAGE_BY_EXT: Record<string, string> = {
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  tsx: "typescript",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "javascript",
  json: "json",
  jsonc: "json",
  css: "css",
  scss: "scss",
  less: "less",
  html: "html",
  htm: "html",
  md: "markdown",
  markdown: "markdown",
  py: "python",
  rs: "rust",
  go: "go",
  java: "java",
  c: "c",
  h: "c",
  cc: "cpp",
  cpp: "cpp",
  cxx: "cpp",
  hpp: "cpp",
  cs: "csharp",
  sh: "shell",
  bash: "shell",
  zsh: "shell",
  yaml: "yaml",
  yml: "yaml",
  toml: "ini",
  ini: "ini",
  xml: "xml",
  svg: "xml",
  sql: "sql",
  php: "php",
  rb: "ruby",
  swift: "swift",
  kt: "kotlin",
  scala: "scala",
  lua: "lua",
  dart: "dart",
  r: "r",
  pl: "perl",
  vb: "vb",
  graphql: "graphql",
  dockerfile: "dockerfile",
  txt: "plaintext",
};

export function languageForPath(path: string): string {
  const name = path.split(/[\\/]/).pop()?.toLowerCase() ?? "";
  if (name === "dockerfile") return "dockerfile";
  if (name === "makefile") return "plaintext";
  const ext = name.includes(".") ? name.split(".").pop() ?? "" : "";
  return LANGUAGE_BY_EXT[ext] ?? "plaintext";
}

// VS Code Dark+ palette, matching the IDE window chrome.
monaco.editor.defineTheme("struct-dark", {
  base: "vs-dark",
  inherit: true,
  rules: [
    { token: "comment", foreground: "6a9955" },
    { token: "keyword", foreground: "569cd6" },
    { token: "keyword.control", foreground: "c586c0" },
    { token: "string", foreground: "ce9178" },
    { token: "number", foreground: "b5cea8" },
    { token: "function", foreground: "dcdcaa" },
    { token: "type", foreground: "4ec9b0" },
    { token: "type.identifier", foreground: "4ec9b0" },
    { token: "tag", foreground: "569cd6" },
    { token: "attribute.name", foreground: "9cdcfe" },
    { token: "variable", foreground: "9cdcfe" },
    { token: "constant", foreground: "4fc1ff" },
    { token: "regexp", foreground: "d16969" },
    { token: "delimiter", foreground: "d4d4d4" },
  ],
  colors: {
    "editor.background": "#1e1e1e",
    "editor.foreground": "#d4d4d4",
    "editorLineNumber.foreground": "#858585",
    "editorLineNumber.activeForeground": "#c6c6c6",
    "editor.selectionBackground": "#264f78",
    "editor.inactiveSelectionBackground": "#3a3d41",
    "editor.lineHighlightBackground": "#282828",
    "editor.lineHighlightBorder": "#00000000",
    "editorCursor.foreground": "#aeafad",
    "editorIndentGuide.background1": "#404040",
    "editorIndentGuide.activeBackground1": "#707070",
    "editorWidget.background": "#252526",
    "editorWidget.border": "#454545",
    "editorSuggestWidget.background": "#252526",
    "editorSuggestWidget.border": "#454545",
    "editorHoverWidget.background": "#252526",
    "editorHoverWidget.border": "#454545",
    "editorOverviewRuler.border": "#00000000",
    "minimap.background": "#1e1e1e",
    "scrollbarSlider.background": "#79797966",
    "scrollbarSlider.hoverBackground": "#646464b3",
    "scrollbarSlider.activeBackground": "#bfbfbf66",
    "editorGutter.modifiedBackground": "#3b82f6",
    "editorGutter.addedBackground": "#22c55e",
    "editorGutter.deletedBackground": "#ef4444",
    "editorError.foreground": "#f14c4c",
    "editorWarning.foreground": "#cca700",
    "editorInfo.foreground": "#75beff",
    "input.background": "#3c3c3c",
    "input.border": "#3c3c3c",
    "dropdown.background": "#3c3c3c",
    "dropdown.border": "#3c3c3c",
    "menu.background": "#252526",
    "menu.selectionBackground": "#04395e",
    "list.hoverBackground": "#2a2d2e",
    "list.activeSelectionBackground": "#04395e",
    "focusBorder": "#0078d4",
  },
});

export { monaco };
