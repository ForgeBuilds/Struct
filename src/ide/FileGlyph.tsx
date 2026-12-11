/*
 * File-type glyphs for the IDE (tabs, explorer, breadcrumbs), VS Code-style:
 * a brand icon per language with the official-ish colour, falling back to a
 * tinted document icon for unknown extensions.
 */
import type { IconType } from "react-icons";
import {
  SiC,
  SiCplusplus,
  SiDart,
  SiDocker,
  SiGo,
  SiGraphql,
  SiHtml5,
  SiOpenjdk,
  SiJavascript,
  SiJson,
  SiKotlin,
  SiLua,
  SiMarkdown,
  SiMysql,
  SiPhp,
  SiPython,
  SiReact,
  SiRuby,
  SiRust,
  SiSharp,
  SiSwift,
  SiTypescript,
  SiXml,
} from "react-icons/si";
import { SiCss, SiGnubash, SiSass, SiYaml } from "react-icons/si";
import { IoDocumentTextOutline } from "react-icons/io5";
import { extOf, fileColor } from "./fileMeta";

const GLYPHS: Record<string, { Icon: IconType; color: string }> = {
  ts: { Icon: SiTypescript, color: "#3178c6" },
  mts: { Icon: SiTypescript, color: "#3178c6" },
  cts: { Icon: SiTypescript, color: "#3178c6" },
  tsx: { Icon: SiReact, color: "#61dafb" },
  jsx: { Icon: SiReact, color: "#61dafb" },
  js: { Icon: SiJavascript, color: "#f7df1e" },
  mjs: { Icon: SiJavascript, color: "#f7df1e" },
  cjs: { Icon: SiJavascript, color: "#f7df1e" },
  json: { Icon: SiJson, color: "#cbcb41" },
  jsonc: { Icon: SiJson, color: "#cbcb41" },
  css: { Icon: SiCss, color: "#663399" },
  scss: { Icon: SiSass, color: "#cd6799" },
  html: { Icon: SiHtml5, color: "#e34f26" },
  htm: { Icon: SiHtml5, color: "#e34f26" },
  md: { Icon: SiMarkdown, color: "#9ca3af" },
  markdown: { Icon: SiMarkdown, color: "#9ca3af" },
  py: { Icon: SiPython, color: "#3776ab" },
  rs: { Icon: SiRust, color: "#dea584" },
  go: { Icon: SiGo, color: "#00add8" },
  c: { Icon: SiC, color: "#659ad2" },
  h: { Icon: SiC, color: "#659ad2" },
  cpp: { Icon: SiCplusplus, color: "#00599c" },
  cc: { Icon: SiCplusplus, color: "#00599c" },
  hpp: { Icon: SiCplusplus, color: "#00599c" },
  cs: { Icon: SiSharp, color: "#68217a" },
  java: { Icon: SiOpenjdk, color: "#e76f00" },
  sh: { Icon: SiGnubash, color: "#4eaa25" },
  bash: { Icon: SiGnubash, color: "#4eaa25" },
  zsh: { Icon: SiGnubash, color: "#4eaa25" },
  yaml: { Icon: SiYaml, color: "#cb171e" },
  yml: { Icon: SiYaml, color: "#cb171e" },
  xml: { Icon: SiXml, color: "#f97316" },
  svg: { Icon: SiXml, color: "#ffb13b" },
  sql: { Icon: SiMysql, color: "#e38c00" },
  php: { Icon: SiPhp, color: "#777bb4" },
  rb: { Icon: SiRuby, color: "#cc342d" },
  swift: { Icon: SiSwift, color: "#f05138" },
  kt: { Icon: SiKotlin, color: "#7f52ff" },
  lua: { Icon: SiLua, color: "#2c2d72" },
  dart: { Icon: SiDart, color: "#0175c2" },
  graphql: { Icon: SiGraphql, color: "#e10098" },
};

export function FileGlyph({ name, size = 14 }: { name: string; size?: number }) {
  if (name.toLowerCase() === "dockerfile") {
    return <SiDocker size={size} color="#2496ed" className="shrink-0" />;
  }
  const glyph = GLYPHS[extOf(name)];
  if (glyph) {
    const { Icon, color } = glyph;
    return <Icon size={size} color={color} className="shrink-0" />;
  }
  return <IoDocumentTextOutline size={size} color={fileColor(name)} className="shrink-0" />;
}

export default FileGlyph;
