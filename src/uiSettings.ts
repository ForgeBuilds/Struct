/*
 * Author: madhusudhan
 * Check the LICENSE in the GitHub repo (https://github.com/forgebuilds/Struct) for more information on permissions to use this code.
 */
import { invoke, isNativeRuntime } from "./native";
import { DEFAULT_SEASONAL_THEME_ID, resolveSeasonalTheme, SEASONAL_THEMES } from "./themes/registry";
import type { SeasonalPaletteMode, SeasonalThemeMode } from "./themes/seasonal/types";

export interface UiSettings {
  themeId: string;
  seasonalThemeMode: SeasonalThemeMode;
  /** Which seasonal theme is used when the mode is "on". */
  seasonalThemeId: string;
  /** Per-seasonal-theme surface choice; missing means "auto". */
  seasonalPalettes: Record<string, SeasonalPaletteMode>;
  seasonalDecorations: boolean;
  language: string;
  customBackground: string | null;

  /** -0.35..0.35 brightness safety nudge applied to the custom background. */
  bgBrightness: number;

  accent: string;
  editorFontSize: number;
  editorLineHeight: number;
  tabSize: number;
  wordWrap: boolean;
  showLineNumbers: boolean;
  autoSave: boolean;
  autoSaveDelayMs: number;
  terminalFontSize: number;
  terminalScrollback: number;
  terminalCursorBlink: boolean;

  /** Translucent, blurred surfaces (dialogs, dropdowns, sidebar). */
  glass: boolean;

  /** Disable non-essential animation and transitions. */
  reduceMotion: boolean;
  /** Interface font stack. */
  uiFont: "system" | "rounded" | "serif" | "mono";
  /** Chat message text size in px. */
  chatFontSize: number;
  /** Chat message line-height multiplier. */
  chatLineHeight: number;
  /** Chat column width. */
  chatWidth: "compact" | "default" | "wide";
  /** Chat history sidebar width in px. */
  historySidebarWidth: number;
  /** Max height of the composer textarea before it scrolls, in px. */
  composerMaxHeight: number;
  /** Max tool-executing rounds per agent turn (checkpoints extend it). */
  agentMaxToolRounds: number;
  /** Enter sends the message; off = Ctrl/Cmd+Enter sends, Enter makes a newline. */
  enterToSend: boolean;
  /** Default reasoning effort shown in the composer. */
  defaultEffort: string;
  /** Show the context-window badge in the context strip. */
  showContextBadge: boolean;
  /** Dictation / transcription language hint ("" = follow the system). */
  speechLanguage: string;
  /** Check GitHub releases for updates when the app launches. */
  autoUpdateCheck: boolean;
  /** Default x264 CRF when a video opens in the media editor (14–34). */
  mediaVideoCrf: number;
  /** Default export speed when a video opens in the media editor (0.5–2). */
  mediaExportSpeed: number;
}

export interface ThemePreset {
  id: string;
  label: string;
  base: string;
}

/** Two modes only — Dark and Light. Any other stored id falls back to Dark on load.
 *  Surfaces and ink are derived from `base` at runtime, so every preset (and any
 *  custom color) gets a fully harmonized palette. */
export const THEMES: ThemePreset[] = [
  // True black for OLED dark mode.
  { id: "neo", label: "Dark", base: "#000000" },
  // Soft paper white — easy on the eyes instead of a blinding #fff.
  { id: "paper", label: "Light", base: "#ececec" },
];

export const ACCENT_SWATCHES: Array<{ label: string; value: string }> = [
  { label: "Blue", value: "#4c8dff" },
  { label: "Violet", value: "#8b5cf6" },
  { label: "Emerald", value: "#34d399" },
  { label: "Cyan", value: "#22d3ee" },
  { label: "Amber", value: "#f59e0b" },
  { label: "Rose", value: "#f43f5e" },
  { label: "Lime", value: "#a3e635" },
  { label: "Magenta", value: "#e879f9" },
  { label: "Orange", value: "#fb923c" },
  { label: "Sky", value: "#38bdf8" },
  { label: "Gold", value: "#facc15" },
  { label: "Mint", value: "#6ee7b7" },
];

export const LANGUAGE_OPTIONS = [
  "English",
  "हिंदी",
  "中文",
  "Español",
  "Français",
  "Deutsch",
  "日本語",
  "한국어",
  "Português",
  "Русский",
] as const;

export const LANGUAGE_CODES: Record<(typeof LANGUAGE_OPTIONS)[number], string> = {
  English: "en",
  "हिंदी": "hi",
  中文: "zh",
  Español: "es",
  Français: "fr",
  Deutsch: "de",
  "日本語": "ja",
  "한국어": "ko",
  Português: "pt",
  Русский: "ru",
};

export function getLanguageCode(language: string | null | undefined): string {
  return LANGUAGE_CODES[(language as keyof typeof LANGUAGE_CODES) ?? "English"] ?? "en";
}

export const DEFAULT_UI_SETTINGS: UiSettings = {
  themeId: "neo",
  seasonalThemeMode: "on",
  seasonalThemeId: DEFAULT_SEASONAL_THEME_ID,
  seasonalPalettes: {
    // Autumn and Thanksgiving ship with the cream/amber surface the user
    // preferred; Christmas and Halloween follow the app appearance.
    fall: "light",
    thanksgiving: "light",
  },
  seasonalDecorations: true,
  language: "English",
  customBackground: null,
  bgBrightness: 0,
  accent: "#4c8dff",
  editorFontSize: 12.5,
  editorLineHeight: 20,
  tabSize: 2,
  wordWrap: false,
  showLineNumbers: true,
  autoSave: false,
  autoSaveDelayMs: 1000,
  terminalFontSize: 12.5,
  terminalScrollback: 1000,
  terminalCursorBlink: true,
  glass: true,
  reduceMotion: false,
  uiFont: "system",
  chatFontSize: 14,
  chatLineHeight: 1.6,
  chatWidth: "default",
  historySidebarWidth: 320,
  composerMaxHeight: 160,
  agentMaxToolRounds: 75,
  enterToSend: true,
  defaultEffort: "Medium",
  showContextBadge: true,
  speechLanguage: "",
  autoUpdateCheck: true,
  mediaVideoCrf: 20,
  mediaExportSpeed: 1,
};


const UI_SETTINGS_KEY = "neo.ui-settings.v1";

function inDesktop(): boolean {
  return isNativeRuntime();
}

async function diskRead(key: string): Promise<string | null> {
  try {
    const raw = await invoke<string>("load_state", { key });
    return raw && raw.length > 0 ? raw : null;
  } catch {
    return null;
  }
}

async function diskWrite(key: string, value: string): Promise<boolean> {
  try {
    await invoke("save_state", { key, value });
    return true;
  } catch {
    return false;
  }
}

export async function loadUiSettings(): Promise<UiSettings> {
  const raw = inDesktop() ? await diskRead(UI_SETTINGS_KEY) : localStorage.getItem(UI_SETTINGS_KEY);
  if (!raw) return DEFAULT_UI_SETTINGS;
  try {
    const merged = { ...DEFAULT_UI_SETTINGS, ...JSON.parse(raw) };
    // Theme ids contributed by the removed extensions system can no longer
    // resolve — fall back to the default palette.
    if (typeof merged.themeId !== "string" || !THEMES.some((t) => t.id === merged.themeId)) {
      merged.themeId = DEFAULT_UI_SETTINGS.themeId;
    }
    if (!["auto", "on", "off"].includes(merged.seasonalThemeMode)) {
      merged.seasonalThemeMode = DEFAULT_UI_SETTINGS.seasonalThemeMode;
    }
    if (
      typeof merged.seasonalThemeId !== "string" ||
      !SEASONAL_THEMES.some((theme) => theme.id === merged.seasonalThemeId)
    ) {
      merged.seasonalThemeId = DEFAULT_UI_SETTINGS.seasonalThemeId;
    }
    const rawPalettes = (merged as { seasonalPalettes?: unknown }).seasonalPalettes;
    const validPalettes: Record<string, SeasonalPaletteMode> = {
      ...DEFAULT_UI_SETTINGS.seasonalPalettes,
    };
    if (rawPalettes && typeof rawPalettes === "object" && !Array.isArray(rawPalettes)) {
      for (const theme of SEASONAL_THEMES) {
        const value = (rawPalettes as Record<string, unknown>)[theme.id];
        if (value === "auto" || value === "light" || value === "dark") {
          validPalettes[theme.id] = value;
        }
      }
    }
    merged.seasonalPalettes = validPalettes;
    if (typeof merged.seasonalDecorations !== "boolean") {
      merged.seasonalDecorations = DEFAULT_UI_SETTINGS.seasonalDecorations;
    }
    if (typeof merged.language !== "string" || !LANGUAGE_OPTIONS.includes(merged.language as (typeof LANGUAGE_OPTIONS)[number])) {
      merged.language = DEFAULT_UI_SETTINGS.language;
    }
    if (typeof merged.reduceMotion !== "boolean") merged.reduceMotion = DEFAULT_UI_SETTINGS.reduceMotion;
    if (!["system", "rounded", "serif", "mono"].includes(merged.uiFont)) {
      merged.uiFont = DEFAULT_UI_SETTINGS.uiFont;
    }
    if (!Number.isFinite(merged.chatFontSize)) merged.chatFontSize = DEFAULT_UI_SETTINGS.chatFontSize;
    merged.chatFontSize = Math.max(12, Math.min(18, merged.chatFontSize));
    if (!Number.isFinite(merged.chatLineHeight)) {
      merged.chatLineHeight = DEFAULT_UI_SETTINGS.chatLineHeight;
    }
    merged.chatLineHeight = Math.max(1.3, Math.min(2.2, merged.chatLineHeight));
    if (!["compact", "default", "wide"].includes(merged.chatWidth)) {
      merged.chatWidth = DEFAULT_UI_SETTINGS.chatWidth;
    }
    if (!Number.isFinite(merged.historySidebarWidth)) {
      merged.historySidebarWidth = DEFAULT_UI_SETTINGS.historySidebarWidth;
    }
    merged.historySidebarWidth = Math.max(240, Math.min(480, merged.historySidebarWidth));
    if (!Number.isFinite(merged.composerMaxHeight)) {
      merged.composerMaxHeight = DEFAULT_UI_SETTINGS.composerMaxHeight;
    }
    merged.composerMaxHeight = Math.max(96, Math.min(320, Math.round(merged.composerMaxHeight)));
    if (!Number.isFinite(merged.agentMaxToolRounds)) {
      merged.agentMaxToolRounds = DEFAULT_UI_SETTINGS.agentMaxToolRounds;
    }
    merged.agentMaxToolRounds = Math.max(
      10,
      Math.min(200, Math.round(merged.agentMaxToolRounds)),
    );
    if (typeof merged.enterToSend !== "boolean") merged.enterToSend = DEFAULT_UI_SETTINGS.enterToSend;
    if (typeof merged.defaultEffort !== "string" || !merged.defaultEffort) {
      merged.defaultEffort = DEFAULT_UI_SETTINGS.defaultEffort;
    }
    if (typeof merged.showContextBadge !== "boolean") {
      merged.showContextBadge = DEFAULT_UI_SETTINGS.showContextBadge;
    }
    if (typeof merged.speechLanguage !== "string") {
      merged.speechLanguage = DEFAULT_UI_SETTINGS.speechLanguage;
    }
    if (typeof merged.autoUpdateCheck !== "boolean") {
      merged.autoUpdateCheck = DEFAULT_UI_SETTINGS.autoUpdateCheck;
    }
    if (!Number.isFinite(merged.mediaVideoCrf)) merged.mediaVideoCrf = DEFAULT_UI_SETTINGS.mediaVideoCrf;
    merged.mediaVideoCrf = Math.max(14, Math.min(34, Math.round(merged.mediaVideoCrf)));
    if (!Number.isFinite(merged.mediaExportSpeed)) merged.mediaExportSpeed = DEFAULT_UI_SETTINGS.mediaExportSpeed;
    merged.mediaExportSpeed = Math.max(0.5, Math.min(2, merged.mediaExportSpeed));
    return merged;
  } catch {
    return DEFAULT_UI_SETTINGS;
  }
}

export async function saveUiSettings(s: UiSettings): Promise<void> {
  const raw = JSON.stringify(s);
  if (inDesktop()) {
    const ok = await diskWrite(UI_SETTINGS_KEY, raw);
    if (!ok) localStorage.setItem(UI_SETTINGS_KEY, raw);
  } else {
    localStorage.setItem(UI_SETTINGS_KEY, raw);
  }
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const num = parseInt(full.slice(0, 6), 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => clampByte(v).toString(16).padStart(2, "0")).join("")}`;
}

/** Mix `hex` toward white (amount > 0) or black (amount < 0). amount in [-1, 1]. */
export function shade(hex: string, amount: number): string {
  const [r, g, b] = hexToRgb(hex);
  const target = amount >= 0 ? 255 : 0;
  const t = Math.abs(amount);
  return rgbToHex(r + (target - r) * t, g + (target - g) * t, b + (target - b) * t);
}

export function hexToRgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function isValidHex(hex: string): boolean {
  return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex.trim());
}

function normalizeHex(hex: string): string {
  const h = hex.trim().replace("#", "");
  if (h.length === 3) return `#${h.split("").map((c) => c + c).join("")}`;
  return `#${h}`;
}
/* ── Adaptive / harmony helpers ─────────────────────────────────────── */

/** WCAG relative luminance (0 = black, 1 = white). */
export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG contrast ratio (1..21) between two colors. */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

/** True when the color reads as a dark surface. */
export function isDarkColor(hex: string): boolean {
  return luminance(hex) < 0.35;
}

/** Best readable ink to place on top of `accent` (white unless too bright). */
export function onAccentInk(accent: string): string {
  return contrastRatio(accent, "#ffffff") >= 3 ? "#ffffff" : "#111111";
}

/**
 * Nudge an accent until it is readable against `bg` (WCAG >= target, default
 * 3:1). The hue is preserved — only lightness moves: accents that are too
 * close in luminance to the background get pushed AWAY from it (lightened on
 * dark themes, darkened on light ones). Bounded so it always terminates.
 */
export function harmonizeAccent(accent: string, bg: string, target = 3): string {
  let c = normalizeHex(accent);
  const bgLum = luminance(bg);
  for (let i = 0; i < 32 && contrastRatio(c, bg) < target; i++) {
    const dir = luminance(c) > bgLum ? 1 : -1;
    c = shade(c, 0.05 * dir);
  }
  return c;
}

/** Brightness safety nudge in [-1,1]: lifts dark bases, deepens light ones. */
export function applyBrightness(hex: string, delta: number): string {
  if (!delta) return hex;
  const l = luminance(hex);
  return delta > 0 ? shade(hex, delta * (1 - l)) : shade(hex, delta * l);
}

/* Neutral ink ramps — one for dark surfaces, one for light/bright ones.
   Muted/faint sit at WCAG AA+ distances from their base (#1f1f1f / #f7f7f8):
   muted >= 4.5:1, faint >= 3:1 — nothing disappears in either mode. */
const DARK_INK = { primary: "#e5e5e5", secondary: "#a1a1a1", muted: "#8a8a8a", faint: "#757575" };
const LIGHT_INK = { primary: "#1a1a1a", secondary: "#4d4d4d", muted: "#707070", faint: "#8c8c8c" };

const DARK_TOK = { kw: "#c678dd", str: "#98c379", num: "#d19a66", com: "#7f848e", fn: "#61afef", tag: "#e06c75" };
const LIGHT_TOK = { kw: "#a626a4", str: "#50a14f", num: "#986801", com: "#8f9dae", fn: "#4078f2", tag: "#e45649" };

/** Pull neutral ink a touch toward the background hue so text feels native on tinted bg. */
function tintToward(ink: string, base: string, amount: number): string {
  const [r, g, b] = hexToRgb(base);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max - min < 20) return ink; // neutral base → keep neutral ink
  const [ir, ig, ib] = hexToRgb(ink);
  return rgbToHex(ir + (r - ir) * amount, ig + (g - ig) * amount, ib + (b - ib) * amount);
}

/**
 * Nudge an ink color AWAY from the background until it meets a WCAG contrast
 * target (no-op when already readable). Hue-preserving and bounded — this
 * guarantees every text tier stays fully legible on any base, dark or light.
 */
function ensureContrast(ink: string, bg: string, target: number): string {
  let c = ink;
  const bgLum = luminance(bg);
  for (let i = 0; i < 24 && contrastRatio(c, bg) < target; i++) {
    c = shade(c, 0.05 * (luminance(c) > bgLum ? 1 : -1));
  }
  return c;
}

export interface DerivedTheme {
  base: string;
  panel: string;
  elevated: string;
  active: string;
  chrome: string;
  editor: string;
  input: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  textFaint: string;
  onAccent: string;
  isDark: boolean;
}

/**
 * Derive a full readable surface/text system from ANY base color — dark
 * or bright. Panels deepen on light bases, ink flips to dark on bright
 * bases, tints toward the base hue for a harmonized look.
 */
export function deriveTheme(rawBase: string, brightness = 0, accent = "#3b82f6"): DerivedTheme {
  const base = applyBrightness(normalizeHex(rawBase), brightness);
  const dark = isDarkColor(base);
  const dir = dark ? 1 : -1;
  const ink = dark ? DARK_INK : LIGHT_INK;
  const tint = (c: string, amt: number) => tintToward(c, base, amt);
  return {
    base,
    // Slightly larger steps than a mid-gray base needs: on true black every
    // surface has to lift away from zero to stay distinguishable.
    panel: shade(base, 0.04 * dir),
    elevated: shade(base, 0.07 * dir),
    active: shade(base, 0.11 * dir),
    chrome: shade(base, -0.02 * dir),
    editor: base,
    input: shade(base, 0.055 * dir),
    /* Applied AFTER tinting so the hue nudge can never break readability:
       primary 7:1, secondary/muted 4.5:1, faint 3:1 (large/decorative). */
    textPrimary: ensureContrast(tint(ink.primary, 0.06), base, 7),
    textSecondary: ensureContrast(tint(ink.secondary, 0.1), base, 4.5),
    textMuted: ensureContrast(tint(ink.muted, 0.12), base, 4.5),
    textFaint: ensureContrast(tint(ink.faint, 0.14), base, 3),
    onAccent: onAccentInk(accent),
    isDark: dark,
  };
}

export function resolveThemeVars(s: UiSettings): Record<string, string> {
  const theme = THEMES.find((t) => t.id === s.themeId) ?? THEMES[0];
  const custom = !!(s.customBackground && isValidHex(s.customBackground));
  const baseRaw = custom ? normalizeHex(s.customBackground as string) : theme.base;
  const d = deriveTheme(baseRaw, custom ? (s.bgBrightness ?? 0) : 0, s.accent);
  const dark = d.isDark;
  const tok = dark ? DARK_TOK : LIGHT_TOK;
  const alpha = (a: number) => (dark ? "rgba(255,255,255," : "rgba(0,0,0,") + a + ")";
  // Contrast-harmonize the accent against the (possibly derived) background:
  // a very dark accent gets lifted on dark themes, a very bright one gets
  // deepened on light themes — every accent choice stays readable while
  // keeping its hue.
  const accent = harmonizeAccent(s.accent, d.base);
  // Soft-fill visibility adapts to how loud the accent is: quieter on neon
  // accents (they self-announce), stronger on muted ones so tints stay
  // perceptible.
  const accentContrast = contrastRatio(accent, d.base);
  const accentSoftAlpha = accentContrast >= 6 ? 0.12 : accentContrast >= 4 ? 0.16 : 0.2;
  return {
    "--bg-base": d.base,
    // Everything is derived from the base color, so presets and custom
    // backgrounds share one dynamic, readable surface system.
    "--bg-panel": d.panel,
    "--bg-elevated": d.elevated,
    "--bg-active": d.active,
    "--bg-chrome": d.chrome,
    "--bg-editor": d.editor,
    "--bg-input": d.input,
    "--border": alpha(0.08),
    "--border-strong": alpha(0.16),
    "--fill-1": alpha(0.035),
    "--fill-2": alpha(0.07),
    "--fill-3": alpha(0.13),
    "--text-primary": d.textPrimary,
    "--text-secondary": d.textSecondary,
    "--text-muted": d.textMuted,
    "--text-faint": d.textFaint,
    "--accent": accent,
    "--accent-soft": hexToRgba(accent, accentSoftAlpha),
    "--on-accent": onAccentInk(accent),
    // Semantic status ink — flips with the mode so red/green/amber stay
    // fully legible on light surfaces too (never pale-on-white).
    "--danger": dark ? "#f87171" : "#b91c1c",
    "--success": dark ? "#34d399" : "#15803d",
    "--warning": dark ? "#fbbf24" : "#b45309",
    "--code-kw": tok.kw,
    "--code-str": tok.str,
    "--code-num": tok.num,
    "--code-com": tok.com,
    "--code-fn": tok.fn,
    "--code-tag": tok.tag,
  };
}

export function applyUiSettings(s: UiSettings, date = new Date()): void {
  const vars = resolveThemeVars(s);
  const seasonalTheme = resolveSeasonalTheme(s.seasonalThemeMode, date, s.seasonalThemeId);
  for (const [k, v] of Object.entries(vars)) {
    document.documentElement.style.setProperty(k, v);
  }
  document.documentElement.dataset.glass = s.glass ? "1" : "0";
  document.documentElement.dataset.reduceMotion = s.reduceMotion ? "1" : "0";
  document.documentElement.dataset.uiFont =
    s.uiFont === "rounded" || s.uiFont === "serif" || s.uiFont === "mono" ? s.uiFont : "system";
  document.documentElement.dataset.chatWidth =
    s.chatWidth === "compact" || s.chatWidth === "wide" ? s.chatWidth : "default";
  const chatSize = Number(s.chatFontSize);
  document.documentElement.style.setProperty(
    "--chat-font-size",
    `${Number.isFinite(chatSize) ? Math.max(12, Math.min(18, chatSize)) : 14}px`,
  );
  const lineHeight = Number(s.chatLineHeight);
  document.documentElement.style.setProperty(
    "--chat-line-height",
    `${Number.isFinite(lineHeight) ? Math.max(1.3, Math.min(2.2, lineHeight)) : 1.6}`,
  );
  const historyWidth = Number(s.historySidebarWidth);
  document.documentElement.style.setProperty(
    "--history-sidebar-width",
    `${Number.isFinite(historyWidth) ? Math.max(240, Math.min(480, historyWidth)) : 320}px`,
  );
  // Per-theme palette: "auto" follows the app appearance, while "light" and
  // "dark" force the seasonal surface (and its matching code tokens).
  const seasonalPalette = seasonalTheme
    ? s.seasonalPalettes?.[seasonalTheme.id] ?? "auto"
    : "auto";
  const seasonalMode =
    seasonalPalette === "light"
      ? "light"
      : seasonalPalette === "dark"
        ? "dark"
        : isDarkColor(vars["--bg-base"])
          ? "dark"
          : "light";
  document.documentElement.dataset.themeMode = seasonalMode;
  if (seasonalTheme) {
    document.documentElement.dataset.seasonalTheme = seasonalTheme.id;
  } else {
    delete document.documentElement.dataset.seasonalTheme;
  }
  document.documentElement.dataset.seasonalDecorations =
    s.seasonalDecorations ? "1" : "0";
}


const RECENT_FILES_KEY = "neo.recents.files.v1";
const RECENT_FOLDERS_KEY = "neo.recents.folders.v1";
const RECENTS_LIMIT = 8;

function readList(key: string): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function writeList(key: string, list: string[]): void {
  localStorage.setItem(key, JSON.stringify(list));
}

function pushInto(key: string, value: string): string[] {
  const next = [value, ...readList(key).filter((p) => p !== value)].slice(0, RECENTS_LIMIT);
  writeList(key, next);
  return next;
}

export function getRecentFiles(): string[] {
  return readList(RECENT_FILES_KEY);
}

export function pushRecentFile(path: string): string[] {
  return pushInto(RECENT_FILES_KEY, path);
}

export function clearRecentFiles(): void {
  writeList(RECENT_FILES_KEY, []);
}

export function getRecentFolders(): string[] {
  return readList(RECENT_FOLDERS_KEY);
}

export function pushRecentFolder(path: string): string[] {
  return pushInto(RECENT_FOLDERS_KEY, path);
}

export function clearRecentFolders(): void {
  writeList(RECENT_FOLDERS_KEY, []);
}
