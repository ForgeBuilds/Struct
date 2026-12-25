/*
 * Author: madhusudhan
 * Check the LICENSE in the GitHub repo (https://github.com/f-ai-labs/Struct) for more information on permissions to use this code.
 */
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { useTranslation } from "../i18n";
import {
  ACCENT_SWATCHES,
  DEFAULT_UI_SETTINGS,
  LANGUAGE_CODES,
  LANGUAGE_OPTIONS,
  THEMES,
  contrastRatio,
  deriveTheme,
  harmonizeAccent,
  isValidHex,
  clearRecentFiles,
  clearRecentFolders,
  getRecentFiles,
  getRecentFolders,
  type UiSettings,
} from "../uiSettings";
import type { AISettings, ProviderId } from "../types";
import { DEFAULT_SETTINGS, DEFAULT_TOOL_PERMISSIONS } from "../types";
import { PERMISSION_PRESETS, TOOL_CATEGORY_META, permissionPresetId } from "../permissions";
import { PROVIDER_OPTIONS, providerById } from "../providers";
import { checkProviderConnection } from "../providerConnection";
import { 
  loadMcpServers, 
  saveMcpServers, 
  makeServerId, 
  listMcpTools, 
  stopStdio, 
  describeServer, 
  discoverMcpServers,
  scanMachineForMcp,
  serverFingerprint,
  type McpServerConfig,
  type DiscoveredServer,
  type MachineScanResult
} from "../mcp";
import type { LocalModelSelection } from "../localModels";
import LocalModels from "../../components/LocalModels";
import AccountSection from "./AccountSection";
import type { NeoUser, Profile as AccountProfile } from "../lib/auth";
import { byokAllowed, saveRemoteKey, removeRemoteKey } from "../lib/byok";
import * as cloudSync from "../lib/cloudSync";
import appIcon from "../assets/images/icon.png";
import CanvasJSReact from "@canvasjs/react-charts";

import {
  IoChatbubblesOutline,
  IoChatbubbleEllipsesOutline,
  IoClose,
  IoFilmOutline,
  IoFolderOpenOutline,
  IoInformationCircleOutline,
  IoKeypadOutline,
  IoOpenOutline,
  IoPersonCircleOutline,
  IoSearch,
  IoServerOutline,
  IoShieldCheckmarkOutline,
  IoStatsChartOutline,
  IoAdd,
  IoGlobe,
  IoColorFillSharp,
} from "react-icons/io5";
import {
  formatTokens,
  getCachedRateSettings,
  getUsageSnapshot,
  loadTokenRateSettings,
  resetUsage,
  saveTokenRateSettings,
  type UsageSnapshot,
  type TokenRateSettings,
} from "../tokenUsage";
import PluginsPanel from "../../components/plugins";

const CanvasJSChart = CanvasJSReact.CanvasJSChart;

function TokenUsageChart({
  days,
  chartLabel,
  totalLabel,
  emptyLabel,
}: {
  days: UsageSnapshot["last7"];
  chartLabel: string;
  totalLabel: string;
  emptyLabel: string;
}) {
  const weekTotal = days.reduce((sum, day) => sum + day.input + day.output, 0);
  const empty = weekTotal === 0;

  // CanvasJS pie of the last 7 days: each slice is a day's share of the week.
  const options = useMemo(
    () => ({
      animationEnabled: true,
      exportEnabled: true,
      theme: "dark2",
      backgroundColor: "transparent",
      height: 210,
      title: {
        text: chartLabel,
        fontSize: 12,
        fontColor: "#a1a1a1",
        fontWeight: "normal",
      },
      legend: {
        fontSize: 10,
        fontColor: "#a1a1a1",
        markerSize: 6,
      },
      data: [
        {
          type: "pie",
          indexLabel: "{label}: {y}%",
          indexLabelFontSize: 10,
          indexLabelFontColor: "#d4d4d8",
          startAngle: -90,
          dataPoints: days.map((day) => ({
            y: day.input + day.output,
            label: new Date(`${day.date}T00:00:00`).toLocaleDateString(undefined, {
              weekday: "short",
            }),
          })),
        },
      ],
    }),
    [days, chartLabel],
  );

  return (
    <div className="rounded-lg bg-(--fill-0) px-3 py-3">
      <div className="mb-1 flex items-center justify-between text-[10.5px] text-[var(--text-muted)]">
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-(--accent)" />
          {totalLabel}
        </span>
        <span className="tabular-nums">{formatTokens(weekTotal)}</span>
      </div>
      {empty ? (
        <p className="py-10 text-center text-[10.5px] text-[var(--text-faint)]">{emptyLabel}</p>
      ) : (
        <CanvasJSChart options={options} containerProps={{ width: "100%", height: "210px" }} />
      )}
    </div>
  );
}

function TokenShareRing({
  label,
  tokens,
  percent,
  color,
}: {
  label: string;
  tokens: number;
  percent: number;
  color: string;
}) {
  const radius = 30;
  const circumference = 2 * Math.PI * radius;
  const boundedPercent = Math.max(0, Math.min(100, percent));
  return (
    <div
      className="flex items-center gap-2 rounded-lg bg-(--fill-0) px-3 py-2.5"
      role="img"
      aria-label={`${label}: ${boundedPercent}%, ${tokens.toLocaleString()} tokens`}
    >
      <svg viewBox="0 0 72 72" className="h-20 w-20 shrink-0 -rotate-90">
        <circle cx="36" cy="36" r={radius} fill="none" stroke="var(--fill-3)" strokeWidth="7" />
        <circle
          cx="36"
          cy="36"
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={`${(circumference * boundedPercent) / 100} ${circumference}`}
        />
        <text
          x="36"
          y="36"
          dominantBaseline="central"
          textAnchor="middle"
          fill="var(--text-primary)"
          fontSize="13"
          fontWeight="600"
          transform="rotate(90 36 36)"
        >
          {boundedPercent}%
        </text>
      </svg>
      <div className="min-w-0">
        <p className="truncate text-[11px] text-[var(--text-muted)]">{label}</p>
        <p className="mt-0.5 text-[14px] font-semibold tabular-nums text-[var(--text-primary)]">
          {formatTokens(tokens)}
        </p>
      </div>
    </div>
  );
}

export type SectionId =
  | "dashboard"
  | "Theme"
  | "chat"
  | "ai"
  | "agent"
  | "mcp"
  | "editor"
  | "files"
  | "plugins"
  | "data"
  | "shortcuts"
  | "account"
  | "about";

interface SettingsPanelProps {
  open: boolean;
  settings: UiSettings;
  /** Merge a partial patch into the settings and persist. */
  onChange: (patch: Partial<UiSettings>) => void;
  /** Current AI/chat settings (provider, model, keys, …). */
  aiSettings: AISettings;
  /** Replace the AI settings and persist. */
  onAiChange: (next: AISettings) => void;
  /** User picked a local (Ollama) model from the Local Models browser.
   * Returns an error message (e.g. server not reachable), or null on success. */
  onSelectLocalModel: (selection: LocalModelSelection) => void | Promise<string | null>;
  /** Section to show when the panel opens (defaults to "appearance"). */
  initialSection?: SectionId | null;
  onClose: () => void;
  /** Signed-in account (null when signed out). */
  account?: NeoUser | null;
  /** Full profile incl. the BYOK entitlement flag. */
  accountProfile?: AccountProfile | null;
  /** True while the app is checking/restoring the auth session. */
  accountLoading?: boolean;
  /** Re-read the account/profile after edits in the Account tab. */
  onAccountRefresh?: () => void;
  /** Jump to the Teams main view (from the Account tab's Teams card). */
  onOpenTeams?: () => void;
  /** Open workspace folder — used to discover a project-scoped `.mcp.json`. */
  workspaceRoot?: string | null;
  
}

/* ── Small building blocks ─────────────────────────────────────────── */

function Toggle({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative h-5 w-9 shrink-0 rounded-full border transition-colors ${
        checked
          ? "border-transparent bg-(--accent)"
          : "border-(--border) bg-(--fill-2)"
      }`}
    >
      <span
        className={`absolute top-1/2 h-3 w-3 -translate-y-1/2 rounded-full bg-(--on-accent) transition-all ${
          checked ? "left-[18px]" : "left-[3px] opacity-60"
        }`}
      />
    </button>
  );
}

function Slider({
  value,
  min,
  max,
  step,
  unit,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  onChange: (v: number) => void;
}) {
  return (
    <div className="flex shrink-0 items-center gap-2">
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-1.5 w-28 cursor-pointer appearance-none rounded-full bg-(--fill-2) accent-[var(--accent)]"
      />
      <span className="w-12 text-right text-[11px] tabular-nums text-[var(--text-secondary)]">
        {value}
        {unit ?? ""}
      </span>
    </div>
  );
}

function Row({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="group/row flex flex-col gap-3 rounded-md px-2 py-4 transition-colors hover:bg-(--fill-1)/40 sm:flex-row sm:items-center sm:justify-between sm:gap-10">
      <div className="min-w-0 max-w-xl">
        <p className="text-[13px] font-medium text-[var(--text-primary)]">{title}</p>
        {description && (
          <p className="mt-1 text-[11.5px] leading-[1.55] text-[var(--text-muted)]">{description}</p>
        )}
      </div>
      <div className="flex min-w-0 shrink-0 flex-wrap items-center gap-2 sm:justify-end">{children}</div>
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <div className="mb-1 mt-9 flex items-center gap-3 first:mt-0">
      <p className="select-none text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[var(--text-muted)]">
        {children}
      </p>
      <span aria-hidden className="h-px min-w-6 flex-1 bg-(--border)" />
    </div>
  );
}

/** Export a JSON snapshot of all settings via a browser download. */
function exportSettingsSnapshot(ui: UiSettings, ai: AISettings): void {
  const snapshot = {
    app: "Struct",
    exportedAt: new Date().toISOString(),
    uiSettings: ui,
    aiSettings: ai,
  };
  const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `struct-settings-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}
/* ── Main panel ────────────────────────────────────────────────────── */

interface SectionMeta {
  id: SectionId;
  label: string;
  hint: string;
  group: "Personal" | "Workspace" | "AI" | "System";
  labelKey: string;
  hintKey: string;
  groupKey: string;
  keywords: string;
}

const SECTIONS: SectionMeta[] = [
  {
    id: "account",
    label: "Account",
    hint: "Profile, sync and signed-in devices",
    group: "Personal",
    labelKey: "settings.account",
    hintKey: "settings.hintAccount",
    groupKey: "settings.navGroupPersonal",
    keywords: "profile email plan sign in sign out sync avatar name",
  },
  {
    id: "Theme",
    label: "Appearance",
    hint: "Theme, background, fonts and motion",
    group: "Workspace",
    labelKey: "settings.appearance",
    hintKey: "settings.hintAppearance",
    groupKey: "settings.navGroupWorkspace",
    keywords: "theme dark light color colour accent glass translucent blur background contrast brightness font typeface motion animation reduce",
  },
  {
    id: "chat",
    label: "Chat & Composer",
    hint: "Messages, sending, effort and dictation",
    group: "Workspace",
    labelKey: "settings.chat",
    hintKey: "settings.hintChat",
    groupKey: "settings.navGroupWorkspace",
    keywords: "chat message font size width column enter send ctrl effort reasoning context badge dictation speech language voice whisper",
  },
  {
    id: "editor",
    label: "Media editor",
    hint: "Defaults for video export",
    group: "Workspace",
    labelKey: "settings.mediaEditor",
    hintKey: "settings.hintMediaEditor",
    groupKey: "settings.navGroupWorkspace",
    keywords: "media editor image video export quality crf speed ffmpeg",
  },
  {
    id: "ai",
    label: "AI Providers",
    hint: "Provider, connection, model and local context",
    group: "AI",
    labelKey: "settings.aiProviders",
    hintKey: "settings.hintAi",
    groupKey: "settings.navGroupAi",
    keywords: "provider model api key byok openai anthropic google groq ollama llama.cpp freellmapi endpoint temperature context",
  },
  {
    id: "agent",
    label: "Agent",
    hint: "Tool access, approvals and system prompt",
    group: "AI",
    labelKey: "settings.agent",
    hintKey: "settings.hintAgent",
    groupKey: "settings.navGroupAi",
    keywords: "agent system prompt auto approve tool allowance read-only permissions behavior",
  },
  {
    id: "mcp",
    label: "MCP servers",
    hint: "Connect external tools",
    group: "AI",
    labelKey: "settings.mcp",
    hintKey: "settings.hintMcp",
    groupKey: "settings.navGroupAi",
    keywords: "mcp model context protocol tools servers stdio http import claude cursor vscode",
  },
  {
    id: "dashboard",
    label: "Dashboard",
    hint: "Token usage, budgets and rate-limit estimates",
    group: "AI",
    labelKey: "settings.dashboard",
    hintKey: "settings.hintDashboard",
    groupKey: "settings.navGroupAi",
    keywords: "tokens usage cost rate limits statistics budget chart",
  },
  {
    id: "files",
    label: "Files & Save",
    hint: "Autosave and recent items",
    group: "Workspace",
    labelKey: "settings.files",
    hintKey: "settings.hintFiles",
    groupKey: "settings.navGroupWorkspace",
    keywords: "autosave recent files folders save delay",
  },
  {
    id: "shortcuts",
    label: "Shortcuts",
    hint: "Keyboard bindings at a glance",
    group: "Workspace",
    labelKey: "settings.shortcuts",
    hintKey: "settings.hintShortcuts",
    groupKey: "settings.navGroupWorkspace",
    keywords: "keyboard keys hotkeys bindings commands",
  },
  {
    id: "plugins",
    label: "Plugins",
    hint: "Expand agent tools",
    group: "Workspace",
    labelKey: "settings.labelPlugins",
    hintKey: "settings.hintPlugins",
    groupKey: "settings.navGroupWorkspace",
    keywords: "tools extensions plugins",
  },
  {
    id: "data",
    label: "Privacy & Data",
    hint: "Local storage, cloud data and recents",
    group: "System",
    labelKey: "settings.privacy",
    hintKey: "settings.hintPrivacy",
    groupKey: "settings.navGroupSystem",
    keywords: "privacy data storage cloud delete clear recents reset export backup overlay",
  },
  {
    id: "about",
    label: "About",
    hint: "Version, links, updates and build information",
    group: "System",
    labelKey: "settings.about",
    hintKey: "settings.hintAbout",
    groupKey: "settings.navGroupSystem",
    keywords: "version update github links help credits builds",
  },
];

interface ShortcutEntry {
  keys: string;
  label: string;
  labelKey?: string;
  group: "General" | "Chat" | "Media editor";
}

const SHORTCUTS: ShortcutEntry[] = [
  { keys: "Ctrl+Shift+P", label: "Command palette", labelKey: "settings.scCommand", group: "General" },
  { keys: "Ctrl+,", label: "Open settings", labelKey: "settings.scSettings", group: "General" },
  { keys: "Ctrl+Shift+O", label: "Open a workspace folder", group: "General" },
  { keys: "Ctrl+B", label: "Open AI settings", labelKey: "settings.scAi", group: "General" },
  { keys: "Ctrl+Shift+H", label: "Toggle chat history", labelKey: "settings.scHistory", group: "Chat" },
  { keys: "Ctrl+N", label: "New chat", group: "Chat" },
  { keys: "Enter", label: "Send message (Shift+Enter for a newline)", group: "Chat" },
  { keys: "Ctrl/Cmd+Enter", label: "Send when Enter adds a newline", group: "Chat" },
  { keys: "Esc", label: "Stop the agent / close dialogs", group: "Chat" },
  { keys: "Ctrl+Z / Ctrl+Shift+Z", label: "Media editor: undo / redo", group: "Media editor" },
  { keys: "Ctrl+S", label: "Media editor: save / export", labelKey: "settings.scSave", group: "Media editor" },
  { keys: "Space", label: "Media editor: play/pause video", group: "Media editor" },
  { keys: "V H C B I", label: "Media tools: move, pan, crop, brush, pick color", group: "Media editor" },
];


const ACCENT_LABEL_KEYS: Record<string, string> = {
  Blue: "settings.accentBlue",
  Violet: "settings.accentViolet",
  Emerald: "settings.accentEmerald",
  Cyan: "settings.accentCyan",
  Amber: "settings.accentAmber",
  Rose: "settings.accentRose",
  Lime: "settings.accentLime",
  Magenta: "settings.accentMagenta",
  Orange: "settings.accentOrange",
  Sky: "settings.accentSky",
  Gold: "settings.accentGold",
  Mint: "settings.accentMint",
};

/** Sidebar glyphs, one per section (VS Code-style category list). */
const SECTION_ICONS: Record<SectionId, React.ReactNode> = {
  account: <IoPersonCircleOutline size={15} />,
  Theme: <IoColorFillSharp size={15} />,
  chat: <IoChatbubblesOutline size={15} />,
  editor: <IoFilmOutline size={15} />,
  files: <IoFolderOpenOutline size={15} />,
  shortcuts: <IoKeypadOutline size={15} />,
  plugins: <IoAdd size={15} />,
  ai: <IoGlobe size={15} />,
  agent: <IoChatbubbleEllipsesOutline size={15} />,
  mcp: <IoServerOutline size={15} />,
  dashboard: <IoStatsChartOutline size={15} />,
  data: <IoShieldCheckmarkOutline size={15} />,
  about: <IoInformationCircleOutline size={15} />,
};

/** Sidebar group order (labels come from the translated section metadata). */
const GROUP_ORDER: Array<SectionMeta["group"]> = ["Personal", "Workspace", "AI", "System"];

/** Quick starting points for a custom background (dark + soft light). */
const BG_PRESETS = [
  "#000000",
  "#0b0f14",
  "#101418",
  "#16110d",
  "#0d1512",
  "#ececec",
  "#e9e4da",
  "#e6edf5",
];

export default function SettingsPanel({
  open,
  settings,
  onChange,
  aiSettings,
  onAiChange,
  onSelectLocalModel,
  initialSection,
  onClose,
  account = null,
  accountProfile = null,
  accountLoading = false,
  onAccountRefresh,
  onOpenTeams,
  workspaceRoot = null,
}: SettingsPanelProps) {
  const [section, setSection] = useState<SectionId>("Theme");
  const { t, language: selectedValue } = useTranslation(open);
  /** Filters the navigation only — section content is untouched. */
  const [navQuery, setNavQuery] = useState("");
  /** Free-text hex draft for the custom background (committed when valid). */
  const [bgHexDraft, setBgHexDraft] = useState("");
  useEffect(() => {
    setBgHexDraft(settings.customBackground ?? "");
  }, [settings.customBackground]);
  /** Free-text hex draft for the composer background (committed when valid). */
  const [composerBgDraft, setComposerBgDraft] = useState("");
  useEffect(() => {
    setComposerBgDraft(settings.composerBackground ?? "");
  }, [settings.composerBackground]);
  const navQueryNormalized = navQuery.trim().toLowerCase();
  const translatedSections = SECTIONS.map((item) => ({
    ...item,
    label: t(item.labelKey) === item.labelKey ? item.label : t(item.labelKey),
    hint: t(item.hintKey) === item.hintKey ? item.hint : t(item.hintKey),
    group: t(item.groupKey) === item.groupKey ? item.group : t(item.groupKey),
  }));
  const visibleSections = navQueryNormalized
    ? translatedSections.filter((s) =>
        `${s.label} ${s.hint} ${s.group} ${s.keywords}`.toLowerCase().includes(navQueryNormalized)
      )
    : translatedSections;
  // VS Code-style sidebar: fixed category order with a small group label above
  // each cluster. Empty groups disappear while searching.
  const groupedSections = GROUP_ORDER.map((group) => ({
    group,
    items: visibleSections.filter((s) => s.group === group),
  })).filter((entry) => entry.items.length > 0);
  // Stable callbacks: keep AccountSection (memoised) from re-rendering
  // whenever an unrelated settings field changes.
  const refreshAccount = useCallback(() => onAccountRefresh?.(), [onAccountRefresh]);
  // --- AI settings state (mirrors the previous chat settings sidebar) ---
  const [showAiKey, setShowAiKey] = useState(false);
  const [showLocalModels, setShowLocalModels] = useState(false);  const [providerCheckBusy, setProviderCheckBusy] = useState(false);
  const [providerCheckResult, setProviderCheckResult] = useState<{
    message: string;
    ok: boolean;
  } | null>(null);
  const [freeLLMAPIStatus, setFreeLLMAPIStatus] = useState<string | null>(null);
  const [freeLLMAPIStarting, setFreeLLMAPIStarting] = useState(false);
  const [mcpServers, setMcpServers] = useState<McpServerConfig[]>(() => loadMcpServers());
  useEffect(() => {
    const refreshMcp = () => setMcpServers(loadMcpServers());
    window.addEventListener("struct:mcp-servers-restored", refreshMcp);
    return () => window.removeEventListener("struct:mcp-servers-restored", refreshMcp);
  }, []);
  const [mcpName, setMcpName] = useState("");
  const [mcpTransport, setMcpTransport] = useState<"http" | "stdio">("http");
  const [mcpUrl, setMcpUrl] = useState("");
  const [mcpHeaders, setMcpHeaders] = useState("");
  const [mcpCommand, setMcpCommand] = useState("");
  const [mcpArgs, setMcpArgs] = useState("");
  const [mcpCwd, setMcpCwd] = useState("");
  const [mcpEnv, setMcpEnv] = useState("");
  const [mcpError, setMcpError] = useState("");
  const [mcpTest, setMcpTest] = useState<Record<string, string>>({});
  /** Per-discovered-server test status, keyed by server fingerprint. */
  const [mcpDiscoveredTest, setMcpDiscoveredTest] = useState<Record<string, string>>({});
  // --- MCP auto-discovery state ---
  const [mcpDiscovered, setMcpDiscovered] = useState<DiscoveredServer[] | null>(null);
  const [mcpScanBusy, setMcpScanBusy] = useState(false);
  /** No-config scan of the machine: apps, runtimes, running MCP servers. */
  const [machineScanBusy, setMachineScanBusy] = useState(false);
  const [machineScan, setMachineScan] = useState<MachineScanResult | null>(null);
  const [machineScanError, setMachineScanError] = useState("");
  /** Ids of discovered entries the user has imported, so the row can be
   *  marked as done instead of silently vanishing from the list. */
  const [mcpImported, setMcpImported] = useState<string[]>([]);
  // --- BYOK key management state (Account-aware) ---
  const signedIn = !!account;
  const [byokDraft, setByokDraft] = useState("");
  const [byokBusy, setByokBusy] = useState(false);
  const [byokMsg, setByokMsg] = useState<string | null>(null);
  // --- Cloud data management state ---
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudMsg, setCloudMsg] = useState<string | null>(null);
  const ensureFreeLLMAPI = useCallback(async (openDashboard: boolean) => {
    if (!window.neoDesktop) {
      setFreeLLMAPIStatus("The bundled router is available in the Struct desktop app.");
      return;
    }
    setFreeLLMAPIStarting(true);
    setFreeLLMAPIStatus(null);
    try {
      await window.neoDesktop.invoke<string>(
        openDashboard ? "freellmapi_open_dashboard" : "freellmapi_start"
      );
      setFreeLLMAPIStatus(
        openDashboard
          ? "Router ready. Add your provider keys in its dashboard, then paste its unified API key below."
          : "Local router is running."
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setFreeLLMAPIStatus(
        /native command is not implemented: freellmapi_/i.test(message)
          ? "This Struct build predates the embedded router. Restart the development app or install a new desktop build, then try again."
          : message
      );
    } finally {
      setFreeLLMAPIStarting(false);
    }
  }, []);

  useEffect(() => {
    if (aiSettings.provider === "freellmapi" && window.neoDesktop) {
      void ensureFreeLLMAPI(false);
    }
  }, [aiSettings.provider, ensureFreeLLMAPI]);

  const handleLanguageChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const nextLanguage = event.target.value;
    if (nextLanguage && nextLanguage !== selectedValue) {
      onChange({ language: nextLanguage });
    }
  };

  // Reset the BYOK draft when the provider (or auth state) changes.
  useEffect(() => {
    setByokDraft("");
    setByokMsg(null);
  }, [aiSettings.provider, signedIn]);

  const keyConfigured = !!aiSettings.apiKey;
  /**
   * BYOK keys live in the account, so the only requirement now is being signed
   * in — there is no paid plan gating them. While the profile is still loading
   * we show neither the editor nor the sign-in prompt, so a slow network never
   * flashes "locked" at a returning user.
   */
  const byokEntitled = byokAllowed(accountProfile, signedIn);
  const byokLocked = !accountLoading && !byokEntitled;

  /** Persist the provider key — encrypted server-side, account only. */
  const handleSaveByokKey = async () => {
    if (!byokEntitled) {
      setByokMsg(t("settings.signInToStore"));
      return;
    }
    setByokBusy(true);
    setByokMsg(null);
    try {
      await saveRemoteKey(aiSettings.provider, byokDraft);
      onAiChange({ ...aiSettings, apiKey: byokDraft.trim() });
      setByokMsg(t("settings.keySaved"));
      setByokDraft("");
    } catch (e) {
      let message = e instanceof Error ? e.message : String(e);
      if (aiSettings.provider === "freellmapi" && /unknown provider/i.test(message)) {
        message =
          "Your account service does not recognize FreeLLMAPI yet. Deploy the updated Supabase api-keys function, then try saving this key again.";
      }
      if (/BYOK_ENCRYPTION_KEY secret is missing or not 64 hex chars/i.test(message)) {
        message =
          t("settings.byokNoServer");
      }
      if (/upgraded plan|paywall|byok requires/i.test(message)) {
        message =
          t("settings.byokPaywall");
      }
      setByokMsg(message);
    } finally {
      setByokBusy(false);
    }
  };

  const handleRemoveByokKey = async () => {
    if (!byokEntitled) return;
    setByokBusy(true);
    setByokMsg(null);
    try {
      await removeRemoteKey(aiSettings.provider);
      onAiChange({ ...aiSettings, apiKey: "" });
      setByokMsg(t("settings.keyRemoved"));
    } catch (e) {
      setByokMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setByokBusy(false);
    }
  };

  // --- Dashboard (token usage + rate limits) state ---
  const [usageTick, setUsageTick] = useState(0);
  const [micTest, setMicTest] = useState<{ busy: boolean; message: string }>({
    busy: false,
    message: "",
  });

  /** Record 3s from the system default mic and report its peak level. */
  const testMicrophone = async () => {
    setMicTest({ busy: true, message: "Recording 3 seconds…" });
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const context = new AudioContext();
      const source = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      let peak = 0;
      const started = performance.now();
      await new Promise<void>((resolve) => {
        const tick = () => {
          analyser.getByteTimeDomainData(data);
          let sum = 0;
          for (const value of data) {
            const normalized = (value - 128) / 128;
            sum += normalized * normalized;
          }
          peak = Math.max(peak, Math.sqrt(sum / data.length));
          if (performance.now() - started > 3000) resolve();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      await context.close();
      setMicTest({
        busy: false,
        message:
          peak > 0.02
            ? `Peak level ${peak.toFixed(3)} – the mic is picking you up.`
            : peak > 0.004
              ? `Peak level ${peak.toFixed(3)} – quiet; try another mic or raise the input volume.`
              : `Peak level ${peak.toFixed(3)} – almost silent; this device isn't capturing your voice.`,
      });
    } catch (error) {
      setMicTest({
        busy: false,
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      stream?.getTracks().forEach((track) => track.stop());
    }
  };
  const [rateSettings, setRateSettings] = useState<TokenRateSettings>(() =>
    getCachedRateSettings()
  );

  // Load persisted rate settings once, and live-refresh usage numbers while
  // the dashboard tab is open (agent runs keep recording in the background).
  useEffect(() => {
    void loadTokenRateSettings().then(setRateSettings);
  }, []);
  useEffect(() => {
    if (section !== "dashboard") return;
    const id = window.setInterval(() => setUsageTick((t) => t + 1), 2000);
    return () => window.clearInterval(id);
  }, [section]);
  const [buildsInfoOpen, setBuildsInfoOpen] = useState(false);
  const buildsInfoRef = useRef<HTMLDivElement>(null);
  // Bumped after clearing recents so the preview lists refresh.
  const [recentsVersion, setRecentsVersion] = useState(0);
  const [shortcutQuery, setShortcutQuery] = useState("");
  const [diagCopied, setDiagCopied] = useState(false);
  const contentScrollRef = useRef<HTMLDivElement>(null);
  // Jump back to the top when switching categories.
  useEffect(() => {
    contentScrollRef.current?.scrollTo({ top: 0 });
  }, [section]);

  // Close the popover on outside click or Escape.
  useEffect(() => {
    if (!buildsInfoOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!buildsInfoRef.current?.contains(e.target as Node)) setBuildsInfoOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setBuildsInfoOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [buildsInfoOpen]);

  /** Seed the drafts from the current settings each time the panel opens. An
   *  effect event so the `[open]` dependency stays authoritative and editing a
   *  draft is never clobbered by an unrelated settings change. */
  const seedDrafts = useEffectEvent(() => {
    setSection(initialSection ?? "Theme");
    setShowLocalModels(false);
    setShowAiKey(false);
  });

  useEffect(() => {
    if (open) seedDrafts();
  }, [open]);

  // Jump to a requested section while the panel is already open (e.g. Ctrl+B).
  useEffect(() => {
    if (open && initialSection) setSection(initialSection);
  }, [open, initialSection]);

  const updateAi = <K extends keyof AISettings>(key: K, value: AISettings[K]) => {
    setProviderCheckResult(null);
    onAiChange({ ...aiSettings, [key]: value });
  };

  const handleAiProviderChange = (nextId: ProviderId) => {
    setProviderCheckResult(null);
    const spec = providerById(nextId);
    const prevSpec = aiSettings.provider ? providerById(aiSettings.provider) : undefined;
    const knownProviderUrl = Object.values(PROVIDER_OPTIONS)
      .map((provider) => providerById(provider.id).defaultBaseUrl)
      .filter(Boolean);
    const currentUrlIsLocal =
      /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/i.test(
        aiSettings.baseUrl.trim()
      );
    const nextProviderIsHosted =
      nextId !== "custom" &&
      nextId !== "ollama" &&
      nextId !== "llamacpp" &&
      nextId !== "freellmapi";
    const usingDefaultUrl =
      !aiSettings.baseUrl ||
      (prevSpec !== undefined && aiSettings.baseUrl === prevSpec.defaultBaseUrl) ||
      knownProviderUrl.includes(aiSettings.baseUrl) ||
      (currentUrlIsLocal && nextProviderIsHosted);
    const usingDefaultModel =
      !aiSettings.model || (prevSpec !== undefined && aiSettings.model === prevSpec.defaultModel);
    onAiChange({
      ...aiSettings,
      provider: nextId,
      baseUrl: usingDefaultUrl ? spec.defaultBaseUrl : aiSettings.baseUrl,
      model:
        nextId === "freellmapi" || usingDefaultModel
          ? spec.defaultModel
          : aiSettings.model,
    });
  };

  const aiSpec = providerById(aiSettings.provider);
  const aiNeedsKey = aiSpec.needsAuth;

  const testProvider = async () => {
    setProviderCheckBusy(true);
    setProviderCheckResult(null);
    try {
      const settingsToCheck = {
        ...aiSettings,
        apiKey: byokDraft.trim() || aiSettings.apiKey,
      };
      setProviderCheckResult({
        message: await checkProviderConnection(settingsToCheck),
        ok: true,
      });
    } catch (error) {
      setProviderCheckResult({
        message: error instanceof Error ? error.message : String(error),
        ok: false,
      });
    } finally {
      setProviderCheckBusy(false);
    }
  };

  /** Copy a short environment summary for bug reports. */
  const copyDiagnostics = async () => {
    const lines = [
      "Struct v1.18.0",
      `Runtime: ${window.neoDesktop ? "Desktop" : "Web"}`,
      `Platform: ${navigator.platform || "unknown"}`,
      `Language: ${navigator.language}`,
      `User agent: ${navigator.userAgent}`,
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setDiagCopied(true);
      window.setTimeout(() => setDiagCopied(false), 1600);
    } catch {
      setDiagCopied(false);
    }
  };

  /** Parse a JSON object field (headers / env); null + inline error on failure. */
  const parseJsonObject = (raw: string, label: string): Record<string, string> | null => {
    const trimmed = raw.trim();
    if (!trimmed) return {};
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("expected a JSON object");
      }
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        out[k] = String(v);
      }
      return out;
    } catch (e) {
      setMcpError(`${label}: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }
  };

  const addMcpServer = () => {
    const name = mcpName.trim();
    if (!name) return;
    setMcpError("");
    let server: McpServerConfig;
    if (mcpTransport === "http") {
      const url = mcpUrl.trim();
      if (!url) {
        setMcpError(t("settings.mcpNeedUrl"));
        return;
      }
      const headers = parseJsonObject(mcpHeaders, "Headers");
      if (headers === null) return;
      server = {
        id: makeServerId(),
        name,
        enabled: true,
        transport: "http",
        url,
        headers: Object.keys(headers).length > 0 ? headers : undefined,
      };
    } else {
      const command = mcpCommand.trim();
      if (!command) {
        setMcpError(t("settings.mcpNeedCmd"));
        return;
      }
      const env = parseJsonObject(mcpEnv, "Env");
      if (env === null) return;
      // Split args on whitespace, honouring double-quoted values.
      const args = (mcpArgs.match(/(?:[^\s"]+|"[^"]*")+/g) ?? []).map((a) =>
        a.replace(/^"|"$/g, "")
      );
      server = {
        id: makeServerId(),
        name,
        enabled: true,
        transport: "stdio",
        command,
        args,
        cwd: mcpCwd.trim() || undefined,
        env: Object.keys(env).length > 0 ? env : undefined,
      };
    }
    const next = [...mcpServers, server];
    setMcpServers(next);
    saveMcpServers(next);
    setMcpName("");
    setMcpUrl("");
    setMcpHeaders("");
    setMcpCommand("");
    setMcpArgs("");
    setMcpCwd("");
    setMcpEnv("");
  };

  const toggleMcpServer = (id: string) => {
    const next = mcpServers.map((s) => (s.id === id ? { ...s, enabled: !s.enabled } : s));
    setMcpServers(next);
    saveMcpServers(next);
  };

  const removeMcpServer = (id: string) => {
    const target = mcpServers.find((s) => s.id === id);
    if (target?.transport === "stdio") void stopStdio(id);
    const next = mcpServers.filter((s) => s.id !== id);
    setMcpServers(next);
    saveMcpServers(next);
  };

  /** Scan for MCP configs other tools already wrote on this machine. */
  const scanForMcpServers = async () => {
    setMcpScanBusy(true);
    try {
      const found = await discoverMcpServers(workspaceRoot);
      setMcpDiscovered(found);
      setMcpImported([]);
      setMcpDiscoveredTest({});
      if (found.length === 0) {
        setMcpError(
          t("settings.mcpNoneFound")
        );
      }
    } finally {
      setMcpScanBusy(false);
    }
  };

  /** Copy one discovered server into our own config, keeping it editable. */
  const importDiscoveredServer = (entry: DiscoveredServer) => {
    // Fresh id: the discovered one is regenerated on every scan, so reusing it
    // would collide with a previously imported copy of the same server.
    const server: McpServerConfig = { ...entry.server, id: makeServerId(), enabled: true };
    const next = [...mcpServers, server];
    setMcpServers(next);
    saveMcpServers(next);
    setMcpImported((prev) => [...prev, serverFingerprint(server)]);
  };

  /** Import every discovered server that isn't already configured. */
  const importAllDiscovered = () => {
    const existing = new Set(mcpServers.map(serverFingerprint));
    const fresh = (mcpDiscovered ?? []).filter((d) => !existing.has(serverFingerprint(d.server)));
    if (fresh.length === 0) return;
    // De-dupe against each other too, so importing "all" from two apps that both
    // list the same server doesn't create a duplicate pair.
    const seen = new Set(existing);
    const toAdd: McpServerConfig[] = [];
    for (const d of fresh) {
      const fp = serverFingerprint(d.server);
      if (seen.has(fp)) continue;
      seen.add(fp);
      toAdd.push({ ...d.server, id: makeServerId(), enabled: true });
    }
    if (toAdd.length === 0) return;
    const next = [...mcpServers, ...toAdd];
    setMcpServers(next);
    saveMcpServers(next);
    setMcpImported(toAdd.map(serverFingerprint));
  };

  /**
   * Try one discovered server: handshake + tools/list. Starting a local stdio
   * server runs a command on this machine, so it asks first and shows exactly
   * what will run. The process is stopped again afterwards.
   */
  const testDiscoveredServer = async (entry: DiscoveredServer) => {
    const fp = serverFingerprint(entry.server);
    if (
      entry.server.transport === "stdio" &&
      !window.confirm(
        t("settings.mcpTestConfirm", {
          name: entry.name,
          target: describeServer(entry.server),
        }),
      )
    ) {
      return;
    }
    setMcpDiscoveredTest((prev) => ({ ...prev, [fp]: "…" }));
    try {
      const tools = await listMcpTools(entry.server);
      setMcpDiscoveredTest((prev) => ({
        ...prev,
        [fp]: t("settings.mcpTools", {
          count: tools.length,
          s: tools.length === 1 ? "" : "s",
        }),
      }));
    } catch (e) {
      setMcpDiscoveredTest((prev) => ({
        ...prev,
        [fp]: `✕ ${e instanceof Error ? e.message : String(e)}`,
      }));
    } finally {
      if (entry.server.transport === "stdio") void stopStdio(entry.server.id);
    }
  };

  /** Scan the computer itself: installed MCP apps, runtimes, running servers. */
  const scanMachine = async () => {
    setMachineScanBusy(true);
    setMachineScanError("");
    try {
      setMachineScan(await scanMachineForMcp());
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setMachineScanError(
        /outside Electron/i.test(message)
          ? t("settings.mcpMachineDesktopOnly")
          : /not implemented/i.test(message)
            ? t("settings.mcpMachineRestart")
            : message,
      );
    } finally {
      setMachineScanBusy(false);
    }
  };

  /** Adopt a running local MCP endpoint as a configured HTTP server. */
  const addMachineServer = (s: MachineScanResult["servers"][number]) => {
    const server: McpServerConfig = {
      id: makeServerId(),
      name: s.serverName || `Local MCP :${s.port}`,
      enabled: true,
      transport: "http",
      url: s.url,
    };
    const next = [...mcpServers, server];
    setMcpServers(next);
    saveMcpServers(next);
  };

  /** Live connectivity check: handshake + tools/list. */
  const testMcpServer = async (s: McpServerConfig) => {
    setMcpTest((prev) => ({ ...prev, [s.id]: "…" }));
    try {
      const tools = await listMcpTools(s);
      setMcpTest((prev) => ({
        ...prev,
        [s.id]: t("settings.mcpTools", { count: tools.length, s: tools.length === 1 ? "" : "s" }),
      }));
    } catch (e) {
      setMcpTest((prev) => ({
        ...prev,
        [s.id]: `✕ ${e instanceof Error ? e.message : String(e)}`,
      }));
    }
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // A nested dialog (sign-in modal) owns Escape while focus is inside it.
      const target = e.target as Element | null;
      if (target?.closest?.('[role="dialog"]')) return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, onClose]);

  if (!open) return null;

  // Token usage snapshot for the Dashboard tab; usageTick only forces a
  // re-render every 2s while the tab is open.
  const usageSnapshot = getUsageSnapshot();
  void usageTick;
  const activeMeta = SECTIONS.find((s) => s.id === section) ?? SECTIONS[0];
  return (
    <div
      className="dialog-backdrop fixed inset-0 z-[95] flex items-center justify-center bg-[-var(--bg-panel] p-2 sm:p-6"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="panel-in flex h-[min(780px,94vh)] w-full max-w-7xl flex-col overflow-hidden rounded-xl bg-transparent sm:flex-row">
        {/* ── Left nav */}
        <aside className="flex shrink-0 flex-col bg-[var(--bg-panel)] sm:w-[244px] ">
          <p className="hidden px-4 pb-1.5 pt-4 text-[11px] font-medium text-[var(--text-muted)] sm:block">
            {t("app.settings")}
          </p>
          <div className="hidden px-3 pb-2 pt-2.5 sm:block">
            <div className="relative">
              <IoSearch className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-faint)]" />
              <input
                type="text"
                value={navQuery}
                onChange={(e) => setNavQuery(e.target.value)}
                placeholder={t("settings.search")}
                spellCheck={false}
                aria-label={t("settings.search")}
                className="h-8 w-full rounded-md bg-(--fill-1) pl-8 pr-8 text-[12px] text-[var(--text-primary)] outline-none transition placeholder:text-[var(--text-faint)] focus:border-(--border-strong)"
              />
              {navQuery && (
                <button
                  type="button"
                  onClick={() => setNavQuery("")}
                  aria-label={t("settings.clearSearch")}
                  className="absolute right-1.5 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-[var(--text-faint)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
                >
                  <IoClose size={12} />
                </button>
              )}
            </div>
          </div>
          <nav className="flex min-h-0 flex-1 items-center gap-0.5 overflow-x-auto p-1.5 sm:flex-col sm:items-stretch sm:gap-0 sm:overflow-x-visible sm:overflow-y-auto sm:p-2.5">

            {visibleSections.length === 0 && (
              <p className="hidden px-2 py-3 text-[11px] leading-4 text-[var(--text-muted)] sm:block">
                {t("settings.noSectionMatch", { query: navQuery.trim() })}
              </p>
            )}
            {groupedSections.map(({ group, items }) => (
              <div
                key={group}
                className="flex shrink-0 items-center gap-0.5 sm:flex-col sm:items-stretch sm:gap-0.5"
              >
                <p className="hidden px-2 pb-1 pt-3 text-[9.5px] font-semibold uppercase tracking-[0.09em] text-[var(--text-faint)] sm:block">
                  {group}
                </p>
                {items.map((s) => {
                  const active = section === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSection(s.id)}
                      aria-current={active ? "page" : undefined}
                      title={s.label}
                      className={`group flex shrink-0 items-center justify-center gap-2 rounded-md px-2.5 py-2 text-left text-[12px] transition-colors sm:w-full sm:justify-start sm:py-[7px] ${
                        active
                          ? "bg-(--fill-2) text-[var(--text-primary)]"
                          : "text-[var(--text-secondary)] hover:bg-(--fill-1) hover:text-[var(--text-primary)]"
                      }`}
                    >
                      <span
                        aria-hidden
                        className={`inline-flex shrink-0 ${
                          active
                            ? "text-(--accent)"
                            : "text-[var(--text-faint)] group-hover:text-[var(--text-muted)]"
                        }`}
                      >
                        {SECTION_ICONS[s.id]}
                      </span>
                      <span className="hidden min-w-0 flex-1 truncate sm:inline">{s.label}</span>
                      {!signedIn && s.id === "account" && (
                        <span
                          className="hidden shrink-0 text-[var(--text-faint)] sm:inline"
                          role="img"
                          aria-label={t("settings.signInRequired")}
                          title={t("settings.signInRequired")}
                        >
                          Sign/Log in
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>
{/*           
          <div className="hidden px-3 py-2.5 text-[10px] text-[var(--text-faint)] sm:block">
            <div ref={buildsInfoRef} className="relative flex items-center justify-between gap-2">
              <span className="relative">V1.19.0</span>
              <button
                type="button"
                aria-label={t("settings.aboutBuilds")}
                aria-expanded={buildsInfoOpen}
                className="inline-flex items-center text-[var(--text-faint)] transition hover:text-[var(--text-secondary)]"
                onClick={() => setBuildsInfoOpen((v) => !v)}
              >
                <IoInformationCircleOutline className="h-4 w-4" />
              </button>

              {buildsInfoOpen && (
                <div className="relative bottom-0 right-0 z-50 w-72 rounded-lg bg-[var(--bg-elevated)] p-4 text-left shadow-[0_10px_32px_rgba(0,0,0,0.5)]">
                  <p className="text-xs font-medium text-[var(--text-primary)]">
                    {t("settings.buildsTitle")}
                  </p>

                  <p className="mt-2 text-xs leading-5 text-[var(--text-secondary)]">
                    {t("settings.buildsOfficial").split("{link}")[0]}
                    <a
                      href="https://github.com/f-ai-labs/Struct"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[var(--text-primary)] hover:underline"
                    >
                      {t("settings.buildsLink")}
                    </a>
                  </p>

                  <p className="mt-2 text-xs leading-5 text-[var(--text-secondary)]">
                    {t("settings.buildsNightly")}
                  </p>
                </div>
              )}
            </div>
          </div> */}
        </aside>

        {/* ── Content */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col ">
          <header className="flex shrink-0 items-center justify-between gap-3  px-7 py-4">
            <div className="min-w-0">
              <p className="text-[9.5px] font-semibold uppercase tracking-[0.1em] text-[var(--text-faint)]">
                {activeMeta.group}
              </p>
              <h2 className="mt-0.5 truncate text-[15px] font-medium text-[var(--text-primary)]">
                {activeMeta.label}
              </h2>
              <p className="mt-0.5 truncate text-[11.5px] text-[var(--text-muted)]">{activeMeta.hint}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t("settings.close")}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-red-500 hover:text-[var(--text-primary)]"
            >
              <IoClose size={19} />
            </button>
          </header>

          <div ref={contentScrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <div key={section} className="settings-content-in mx-auto w-full max-w-5xl px-6 py-7 sm:px-8">

            {section === "Theme" && (
              <div>
                {/* <SectionTitle>{t("settings.theme")}</SectionTitle> */}
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {THEMES.map((th) => {
                    const selected = settings.themeId === th.id && !settings.customBackground;
                    const preview = deriveTheme(th.base);
                    return (
                      <button
                        key={th.id}
                        type="button"
                        onClick={() => onChange({ themeId: th.id, customBackground: null })}
                        className={`rounded-lg border p-2 text-left transition ${
                          selected
                            ? "border-(--accent) bg-(--fill-1)"
                            : "border-(--border) hover:border-(--border-strong) hover:bg-(--fill-1)"
                        }`}
                      >
                        <div className="mb-1.5 flex gap-1">
                          {[preview.base, preview.panel, preview.elevated, preview.active].map((c) => (
                            <span
                              key={c}
                              className="h-4 flex-1 rounded-[3px] border border-(--border)"
                              style={{ background: c }}
                            />
                          ))}
                        </div>
                        <span className={`flex items-center gap-1.5 text-[11.5px] ${selected ? "text-[var(--text-primary)]" : "text-[var(--text-secondary)]"}`}>
                          {th.id === "neo" ? t("settings.themeDark") : t("settings.themeLight")}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* <SectionTitle>{t("settings.surface")}</SectionTitle>
                <Row
                  title={t("settings.glassy")}
                  description={t("settings.glassyDesc")}
                >
                  <Toggle checked={settings.glass ?? true} onChange={(v) => onChange({ glass: v })} />
                </Row> */}

                <SectionTitle>{t("settings.background")}</SectionTitle>
                <Row title={t("settings.customBg")} description={t("settings.customBgDesc")}>
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    <input
                      type="color"
                      aria-label={t("settings.customBg")}
                      value={
                        settings.customBackground && isValidHex(settings.customBackground)
                          ? settings.customBackground
                          : (THEMES.find((th) => th.id === settings.themeId) ?? THEMES[0]).base
                      }
                      onChange={(e) => onChange({ customBackground: e.target.value })}
                      className="h-7 w-9 cursor-pointer rounded border border-(--border) bg-transparent p-0.5"
                    />
                    <input
                      type="text"
                      value={bgHexDraft}
                      onChange={(e) => setBgHexDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") e.currentTarget.blur();
                      }}
                      onBlur={() => {
                        const raw = bgHexDraft.trim();
                        const normalized = raw.startsWith("#") ? raw : `#${raw}`;
                        if (isValidHex(normalized)) onChange({ customBackground: normalized });
                        else setBgHexDraft(settings.customBackground ?? "");
                      }}
                      placeholder="#000000"
                      spellCheck={false}
                      aria-label={t("settings.bgHex")}
                      className="h-7 w-20 rounded-md bg-(--fill-1) px-2 font-mono text-[10.5px] text-[var(--text-primary)] outline-none transition placeholder:text-[var(--text-faint)] focus:border-(--border-strong)"
                    />
                    {settings.customBackground && (
                      <button
                        type="button"
                        onClick={() => onChange({ customBackground: null })}
                        className="rounded-md bg-(--fill-1) px-2 py-1 text-[10.5px] text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
                      >
                        {t("settings.bgReset")}
                      </button>
                    )}
                  </div>
                </Row>
                <Row title={t("settings.bgPresets")} description={t("settings.bgPresetsDesc")}>
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    {BG_PRESETS.map((color) => (
                      <button
                        key={color}
                        type="button"
                        title={color}
                        aria-label={`${t("settings.bgPresets")} ${color}`}
                        onClick={() => onChange({ customBackground: color })}
                        className={`h-5 w-5 rounded-full border transition ${
                          settings.customBackground === color
                            ? "border-(--text-primary)"
                            : "border-(--border-strong) hover:border-(--text-muted)"
                        }`}
                        style={{ background: color }}
                      />
                    ))}
                  </div>
                </Row>
                {settings.customBackground && (
                  <Row title={t("settings.bgBrightness")} description={t("settings.bgBrightnessDesc")}>
                    <div className="flex items-center gap-2">
                      <Slider
                        value={settings.bgBrightness ?? 0}
                        min={-0.35}
                        max={0.35}
                        step={0.05}
                        onChange={(v) => onChange({ bgBrightness: v })}
                      />
                      {(settings.bgBrightness ?? 0) !== 0 && (
                        <button
                          type="button"
                          onClick={() => onChange({ bgBrightness: 0 })}
                          className="rounded-md bg-(--fill-1) px-2 py-1 text-[10.5px] text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
                        >
                          {t("settings.resetBtn")}
                        </button>
                      )}
                    </div>
                  </Row>
                )}
                {settings.customBackground && isValidHex(settings.customBackground) && (() => {
                  const preview = deriveTheme(
                    settings.customBackground,
                    settings.bgBrightness ?? 0,
                    settings.accent,
                  );
                  const previewAccent = harmonizeAccent(settings.accent, preview.base);
                  const ratio = contrastRatio(preview.textPrimary, preview.base);
                  return (
                    <div className="py-4">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[12.5px] font-medium text-[var(--text-primary)]">
                          {t("settings.bgPreview")}
                        </p>
                        <span className="text-[10px] text-[var(--text-faint)]">
                          {preview.isDark ? t("settings.themeDark") : t("settings.themeLight")} ·{" "}
                          {ratio.toFixed(1)}:1
                        </span>
                      </div>
                      <div
                        className="mt-2 rounded-lg border p-3"
                        style={{ background: preview.base, borderColor: preview.active }}
                      >
                        <p className="text-[12px] font-medium" style={{ color: preview.textPrimary }}>
                          {t("settings.bgPreviewTitle")}
                        </p>
                        <p className="mt-0.5 text-[11px]" style={{ color: preview.textSecondary }}>
                          {t("settings.bgPreviewSecondary")}
                        </p>
                        <p className="text-[10px]" style={{ color: preview.textMuted }}>
                          {t("settings.bgPreviewMuted")}
                        </p>
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          <span
                            className="rounded px-2 py-0.5 text-[10px] font-medium"
                            style={{ background: previewAccent, color: preview.onAccent }}
                          >
                            {t("settings.accent")}
                          </span>
                          <span
                            className="rounded px-2 py-0.5 text-[10px]"
                            style={{ background: preview.panel, color: preview.textPrimary }}
                          >
                            {t("settings.surface")}
                          </span>
                          <span
                            className="rounded px-2 py-0.5 text-[10px]"
                            style={{ background: preview.elevated, color: preview.textPrimary }}
                          >
                            {t("settings.bgPreviewElevated")}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })()}


                <SectionTitle>{t("settings.typography")}</SectionTitle>
                <Row title={t("settings.uiFont")} description={t("settings.uiFontDesc")}>
                  <select
                    value={settings.uiFont ?? "system"}
                    onChange={(e) => onChange({ uiFont: e.target.value as UiSettings["uiFont"] })}
                    className="ui-select w-44"
                  >
                    <option value="system">{t("settings.fontSystem")}</option>
                    <option value="rounded">{t("settings.fontRounded")}</option>
                    <option value="serif">{t("settings.fontSerif")}</option>
                    <option value="mono">{t("settings.fontMono")}</option>
                  </select>
                </Row>

                <SectionTitle>{t("settings.motion")}</SectionTitle>
                <Row title={t("settings.reduceMotion")} description={t("settings.reduceMotionDesc")}>
                  <Toggle
                    checked={!!settings.reduceMotion}
                    onChange={(v) => onChange({ reduceMotion: v })}
                  />
                </Row>

                <SectionTitle>{t("settings.accent")}</SectionTitle>
                <div className="flex flex-wrap items-center gap-2 py-2">
                  {ACCENT_SWATCHES.map((sw) => { const accentKey = ACCENT_LABEL_KEYS[sw.label] ?? sw.label; return (
                    <button
                      key={sw.value}
                      type="button"
                      title={typeof accentKey === "string" && accentKey.startsWith("settings.") ? t(accentKey) : accentKey}
                      onClick={() => onChange({ accent: sw.value })}
                      className={`h-5 w-5 rounded-full border transition ${
                        settings.accent === sw.value
                          ? "border-(--text-primary)"
                          : "border-(--border-strong) hover:border-(--text-muted)"
                      }`}
                      style={{ background: sw.value }}
                    />
                    );
                  })}
                  <input
                    type="color"
                    value={isValidHex(settings.accent) ? settings.accent : "var(--accent)"}
                    onChange={(e) => onChange({ accent: e.target.value })}
                    title={t("settings.customAccent")}
                    className="h-6 w-9 cursor-pointer rounded border border-(--border) bg-transparent p-0.5"
                  />
                  <span className="ml-1 font-mono text-[10.5px] text-[var(--text-faint)]">
                    {settings.accent}
                  </span>
                </div>
                <SectionTitle>{t("settings.language")}</SectionTitle>
                <Row title={t("settings.changeLanguage")}>
                  <select
                    value={selectedValue}
                    onChange={handleLanguageChange}
                    className="ui-select w-48"
                  >
                    <option value="" disabled>{t("settings.selectLanguage")}</option>
                    {LANGUAGE_OPTIONS.map((language) => (
                      <option key={language} value={language}>
                        {language}
                      </option>
                    ))}
                  </select>
                </Row>
                          </div>
            )}
            {section === "chat" && (
              <div>
                <SectionTitle>{t("settings.chatMessages")}</SectionTitle>
                <Row title={t("settings.chatFontSize")} description={t("settings.chatFontSizeDesc")}>
                  <Slider
                    value={settings.chatFontSize ?? 14}
                    min={12}
                    max={18}
                    step={0.5}
                    unit="px"
                    onChange={(v) => onChange({ chatFontSize: v })}
                  />
                </Row>
                <Row title={t("settings.chatWidth")} description={t("settings.chatWidthDesc")}>
                  <div className="flex shrink-0 overflow-hidden rounded-md border border-(--border)">
                    {(["compact", "default", "wide"] as const).map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => onChange({ chatWidth: w })}
                        className={`px-3 py-1 text-[11.5px] transition ${
                          (settings.chatWidth ?? "default") === w
                            ? "bg-(--fill-3) text-[var(--text-primary)]"
                            : "text-[var(--text-secondary)] hover:bg-(--fill-2)"
                        }`}
                      >
                        {w === "compact"
                          ? t("settings.widthCompact")
                          : w === "wide"
                            ? t("settings.widthWide")
                            : t("settings.widthDefault")}
                      </button>
                    ))}
                  </div>
                </Row>

                <Row title={t("settings.chatLineHeight")} description={t("settings.chatLineHeightDesc")}>
                  <Slider
                    value={settings.chatLineHeight ?? 1.6}
                    min={1.3}
                    max={2.2}
                    step={0.05}
                    onChange={(v) => onChange({ chatLineHeight: v })}
                  />
                </Row>
                <Row title={t("settings.historyWidth")} description={t("settings.historyWidthDesc")}>
                  <Slider
                    value={settings.historySidebarWidth ?? 320}
                    min={240}
                    max={480}
                    step={10}
                    unit="px"
                    onChange={(v) => onChange({ historySidebarWidth: v })}
                  />
                </Row>

                <SectionTitle>{t("settings.composer")}</SectionTitle>
                <Row title={t("settings.enterToSend")} description={t("settings.enterToSendDesc")}>
                  <Toggle
                    checked={settings.enterToSend !== false}
                    onChange={(v) => onChange({ enterToSend: v })}
                  />
                </Row>
                <Row title={t("settings.composerHeight")} description={t("settings.composerHeightDesc")}>
                  <Slider
                    value={settings.composerMaxHeight ?? 160}
                    min={96}
                    max={320}
                    step={8}
                    unit="px"
                    onChange={(v) => onChange({ composerMaxHeight: v })}
                  />
                </Row>
                <Row title={t("settings.composerBg")} description={t("settings.composerBgDesc")}>
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    <input
                      type="color"
                      aria-label={t("settings.composerBg")}
                      value={
                        settings.composerBackground && isValidHex(settings.composerBackground)
                          ? settings.composerBackground
                          : isValidHex(settings.accent)
                            ? settings.accent
                            : "#4c8dff"
                      }
                      onChange={(e) => onChange({ composerBackground: e.target.value })}
                      className="h-7 w-9 cursor-pointer rounded border border-(--border) bg-transparent p-0.5"
                    />
                    <input
                      type="text"
                      value={composerBgDraft}
                      onChange={(e) => setComposerBgDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") e.currentTarget.blur();
                      }}
                      onBlur={() => {
                        const raw = composerBgDraft.trim();
                        const normalized = raw.startsWith("#") ? raw : `#${raw}`;
                        if (isValidHex(normalized)) onChange({ composerBackground: normalized });
                        else setComposerBgDraft(settings.composerBackground ?? "");
                      }}
                      placeholder="#000000"
                      spellCheck={false}
                      aria-label={t("settings.composerBg")}
                      className="h-7 w-20 rounded-md bg-(--fill-1) px-2 font-mono text-[10.5px] text-[var(--text-primary)] outline-none transition placeholder:text-[var(--text-faint)] focus:border-(--border-strong)"
                    />
                    {settings.composerBackground && (
                      <button
                        type="button"
                        onClick={() => onChange({ composerBackground: null })}
                        className="rounded-md bg-(--fill-1) px-2 py-1 text-[10.5px] text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
                      >
                        {t("settings.bgReset")}
                      </button>
                    )}
                  </div>
                </Row>
                <Row
                  title="Microphone test"
                  description="Records 3 seconds from the system default mic and reports its level."
                >
                  <button
                    type="button"
                    onClick={() => void testMicrophone()}
                    disabled={micTest.busy}
                    className="rounded-md bg-(--fill-1) px-2.5 py-1 text-[11px] text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)] disabled:opacity-50"
                  >
                    {micTest.busy ? "Testing…" : "Test"}
                  </button>
                </Row>
                {micTest.message && (
                  <p className="pb-2 text-[10.5px] leading-4 text-[var(--text-muted)]">
                    {micTest.message}
                  </p>
                )}
                <Row title={t("settings.defaultEffort")} description={t("settings.defaultEffortDesc")}>
                  <select
                    value={settings.defaultEffort ?? "Medium"}
                    onChange={(e) => onChange({ defaultEffort: e.target.value })}
                    className="ui-select w-36"
                  >
                    {["Low", "Medium", "High", "Extra", "Max"].map((effort) => (
                      <option key={effort} value={effort}>{effort}</option>
                    ))}
                  </select>
                </Row>
                <Row title={t("settings.contextBadge")} description={t("settings.contextBadgeDesc")}>
                  <Toggle
                    checked={settings.showContextBadge !== false}
                    onChange={(v) => onChange({ showContextBadge: v })}
                  />
                </Row>

                <SectionTitle>{t("settings.speech")}</SectionTitle>
                <Row title={t("settings.speechLanguage")} description={t("settings.speechLanguageDesc")}>
                  <select
                    value={settings.speechLanguage ?? ""}
                    onChange={(e) => onChange({ speechLanguage: e.target.value })}
                    className="ui-select w-48"
                  >
                    <option value="">{t("settings.speechAuto")}</option>
                    {LANGUAGE_OPTIONS.map((language) => (
                      <option key={language} value={LANGUAGE_CODES[language]}>
                        {language}
                      </option>
                    ))}
                  </select>
                </Row>
              </div>
            )}
            {section === "account" && (
              <AccountSection
                account={account}
                profile={accountProfile}
                authLoading={accountLoading}
                onAccountRefresh={refreshAccount}
                onOpenTeams={onOpenTeams}
              />
            )}
            {section === "ai" &&
              (showLocalModels ? (
                <div className="h-full">
                    <LocalModels
                      onClose={() => setShowLocalModels(false)}
                      onSelectModel={async (selection) => {
                        // Only close the browser when the model is usable. On
                        // success also close the settings dialog so the user
                        // lands straight back in the composer.
                        const err = (await onSelectLocalModel(selection)) ?? null;
                        if (!err) {
                          setShowLocalModels(false);
                          onClose();
                        }
                        return err;
                      }}
                      selectedModel={aiSettings.model}
                    />
                </div>
              ) : (
              <div>
                <SectionTitle>{t("settings.secProvider")}</SectionTitle>
                <Row title={t("settings.aiProvider")} description={t("settings.aiProviderDesc")}>
                  <div className="relative shrink-0">
                    <select
                      value={aiSettings.provider}
                      onChange={(e) => handleAiProviderChange(e.target.value as ProviderId)}
                      className="ui-select w-48"
                    >
                      {PROVIDER_OPTIONS.map((p) => (
                        <option key={p.id} value={p.id} className="bg-[var(--bg-elevated)]">
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </Row>
                {aiSpec.note && (
                  <p className="-mt-1 pb-2 pl-2 text-[11px] leading-4 text-[var(--text-muted)]">
                    {aiSpec.note}
                  </p>
                )}
                {/* {(aiSpec.note || aiNeedsKey) && (
                  <p className="pb-3 text-[11px] leading-4 text-[var(--text-muted)]">
                    {aiSpec.note ??
                      t("settings.apiKeyNote")}
                  </p>
                )} */}
                {aiSettings.provider === "freellmapi" && (
                  <div className="mb-3 rounded-lg bg-(--fill-1) p-3">
                    <p className="mb-2 text-[11px] leading-4 text-[var(--text-secondary)]">
                      Struct includes the router in its desktop app.
                    </p>
                    <ol className="mb-3 list-decimal space-y-1 pl-4 text-[10.5px] leading-4 text-[var(--text-muted)]">
                      <li>Create the local dashboard account.</li>
                      <li>Add API keys for the providers you already have accounts with inside freellmapi</li>
                      <li>Create a unified API key, then paste it in Struct’s API Key field below.</li>
                    </ol>
                    <p className="mb-2 text-[10px] leading-4 text-[var(--text-muted)]">
                      Powered by FreeLLMAPI by Tashfeen Ahmed (MIT License).
                    </p>
                    <button
                      type="button"
                      onClick={() => void ensureFreeLLMAPI(true)}
                      disabled={freeLLMAPIStarting || !window.neoDesktop}
                      className="rounded-md bg-(--fill-2) px-2.5 py-1.5 text-[11px] text-[var(--text-secondary)] transition hover:text-[var(--text-primary)] disabled:opacity-50"
                    >
                      {freeLLMAPIStarting ? "Starting router…" : "Open router setup"}
                    </button>
                    {freeLLMAPIStatus && (
                      <p role="status" className="mt-2 text-[10.5px] leading-4 text-[var(--text-muted)]">
                        {freeLLMAPIStatus}
                      </p>
                    )}
                  </div>
                )}
                <Row title={t("settings.localModelsRow")} description={t("settings.localModelsDesc")}>
                  <button
                    type="button"
                    onClick={() => setShowLocalModels(true)}
                    className="shrink-0 rounded-md bg-(--fill-1) px-2.5 py-1 text-[11px] text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
                  >
                    {t("settings.browse")}
                  </button>
                </Row>
                <SectionTitle>{t("settings.secConnection")}</SectionTitle>
                <Row title={t("settings.apiEndpoint")} description={t("settings.apiEndpointDesc")}>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={aiSettings.baseUrl}
                      onChange={(e) => updateAi("baseUrl", e.target.value)}
                      placeholder={aiSpec.defaultBaseUrl || "https://your-provider.example/v1"}
                      spellCheck={false}
                      className="w-56 shrink-0 rounded-md bg-(--fill-1) px-2.5 py-1.5 text-[12px] text-[var(--text-primary)] outline-none transition placeholder:text-[var(--text-faint)] focus:border-(--border-strong)"
                    />
                    {aiSettings.baseUrl !== aiSpec.defaultBaseUrl && (
                      <button
                        type="button"
                        onClick={() => updateAi("baseUrl", aiSpec.defaultBaseUrl)}
                        className="shrink-0 rounded-md bg-(--fill-1) px-2 py-1.5 text-[10px] text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
                      >
                        Use default
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void testProvider()}
                      disabled={providerCheckBusy}
                      className="shrink-0 rounded-md bg-(--fill-1) px-2.5 py-1.5 text-[11px] text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)] disabled:opacity-50"
                    >
                      {providerCheckBusy ? "Testing…" : "Test connection"}
                    </button>
                  </div>
                </Row>
                {providerCheckResult && (
                  <p
                    role="status"
                    className={`-mt-2 pb-3 text-[11px] leading-4 ${
                      providerCheckResult.ok ? "text-[var(--success)]" : "text-[var(--danger)]"
                    }`}
                  >
                    {providerCheckResult.message}
                  </p>
                )}
                <Row title={t("settings.apiKeyRow")} description={
                  !aiNeedsKey
                    ? "Not required for this provider."
                    : accountLoading
                      ? "Checking your account before loading provider keys."
                      : !signedIn
                        ? "Sign in required — keys live in your account."
                        : byokEntitled
                          ? "Stored encrypted (AES-256-GCM) in your account"
                          : "Locked — sign in to store a provider key in your account."
                }>
                  {aiNeedsKey && !accountLoading && byokEntitled && (
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                          keyConfigured ? "bg-emerald-500" : "bg-zinc-600"
                        }`}
                      />
                      <span className="text-[10.5px] text-[var(--text-muted)]">
                        {keyConfigured ? "configured" : "not set"}
                      </span>
                    </div>
                  )}
                  {aiNeedsKey && byokLocked && (
                    <span className="shrink-0 text-[10.5px] text-[var(--text-muted)]">{t("settings.lockedWord")}</span>
                  )}
                </Row>
                {aiNeedsKey && accountLoading && (
                  <p className="pb-3 text-[11px] leading-4 text-[var(--text-muted)]">
                    {t("settings.checkingSession")}
                  </p>
                )}
                {aiNeedsKey && byokEntitled && (
                  <div className="flex flex-col gap-1.5 pb-3">
                    {/* <p className="text-[10.5px] leading-4 text-[var(--text-muted)]">
                      {t("settings.byokNote")}
                    </p> */}
                    <div className="flex gap-1.5">
                      <div className="relative flex-1">
                        <input
                          type={showAiKey ? "text" : "password"}
                          value={byokDraft}
                          onChange={(e) => {
                            setByokDraft(e.target.value);
                            setProviderCheckResult(null);
                          }}
                          placeholder={
                            keyConfigured ? t("settings.apiKeyReplace") : t("settings.enterApiKey")
                          }
                          spellCheck={false}
                          autoComplete="off"
                          aria-label={`${providerById(aiSettings.provider).label} API key`}
                          disabled={accountLoading}
                          className="w-full rounded-md bg-(--fill-1) py-1.5 pl-2.5 pr-14 text-[12px] text-[var(--text-primary)] outline-none transition placeholder:text-[var(--text-faint)] focus:border-(--border-strong)"
                        />
                        {/*Gonna add function to it later but keeping it off for security purposes*/}
                        {/* <button
                          type="button"
                          onClick={() => setShowAiKey((v) => !v)}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded px-1.5 py-0.5 text-[10.5px] text-[var(--text-muted)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
                        >
                          {showAiKey ? t("settings.hideBtn") : t("settings.showBtn")}
                        </button> */}
                      </div>
                      <button
                        type="button"
                        disabled={byokBusy || accountLoading || !byokDraft.trim()}
                        title={t("settings.saveKeyTitle")}
                        onClick={() => void handleSaveByokKey()}
                        className="shrink-0 rounded-md px-2.5 py-1.5 text-[11px] font-medium transition disabled:opacity-40"
                        style={{ background: "var(--accent)", color: "var(--on-accent)" }}
                      >
                        {t("settings.saveBtn")}
                      </button>
                      {keyConfigured && (
                        <button
                          type="button"
                          disabled={byokBusy || accountLoading}
                          onClick={() => void handleRemoveByokKey()}
                          className="shrink-0 rounded-md bg-(--fill-1) px-2.5 py-1.5 text-[11px] text-[var(--text-secondary)] transition hover:bg-red-500 hover:text-[var(--text-primary)] disabled:opacity-40"
                        >
                          {t("settings.removeBtn")}
                        </button>
                      )}
                    </div>
                    {byokMsg && (
                      <p className="text-[10.5px] leading-4 text-[var(--text-muted)]">{byokMsg}</p>
                    )}
                  </div>
                )}
                {aiNeedsKey && byokLocked && (
                  <div className="flex flex-col gap-2 pb-3">
                    <p className="text-[11px] leading-4 text-[var(--text-muted)]">
                      {t("settings.byokLockedNote")}
                    </p>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSection("account")}
                        className="rounded-md px-2.5 py-1 text-[11px] font-medium transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
                        style={{ background: "var(--accent)", color: "var(--on-accent)"}}
                      >
                        {t("settings.signInBtn")}
                      </button>
                    </div>
                  </div>
                )}

                <SectionTitle>{t("settings.secModel")}</SectionTitle>
                <Row
                  title={t("settings.modelId")}
                  description={
                    aiSettings.provider === "freellmapi"
                      ? "FreeLLMAPI automatically selects a model based on available upstream providers."
                      : t("settings.modelIdDesc")
                  }
                >
                  <input
                    type="text"
                    value={aiSettings.provider === "freellmapi" ? "auto" : aiSettings.model}
                    onChange={(e) => updateAi("model", e.target.value)}
                    placeholder={t("settings.modelPh")}
                    spellCheck={false}
                    disabled={aiSettings.provider === "freellmapi"}
                    className="w-56 shrink-0 rounded-md border border-transparent bg-(--fill-1) px-2.5 py-1.5 text-[12px] text-[var(--text-primary)] outline-none transition placeholder:text-[var(--text-faint)] focus:border-(--border-strong)"
                  />
                </Row>
                <Row title={t("settings.temperature")} description={t("settings.temperatureDesc")}>
                  <Slider value={aiSettings.temperature} min={0} max={2} step={0.1} onChange={(v) => updateAi("temperature", v)} />
                </Row>
                <Row
                  title={t("settings.localContext")}
                  description={t("settings.localContextDesc")}
                >
                  <select
                    aria-label={t("settings.localContext")}
                    value={aiSettings.localContextTokens ?? 16384}
                    onChange={(e) => updateAi("localContextTokens", Number(e.target.value))}
                    className="ui-select"
                  >
                    <option value={0}>{t("settings.localContextAuto")}</option>
                    <option value={4096}>4k</option>
                    <option value={8192}>8k</option>
                    <option value={16384}>16k</option>
                    <option value={32768}>32k</option>
                    <option value={65536}>64k</option>
                    <option value={131072}>128k</option>
                    <option value = {1000000}>1 Million</option>
                  </select>
                </Row>

                <p className="pt-1 text-[10.5px] text-[var(--text-faint)]">
                  {signedIn
                    ? t("settings.aiSyncIn")
                    : t("settings.aiSyncOut")}
                </p>
              </div>
              ))}
            {section === "agent" && (
              <div>
                <SectionTitle>{t("settings.secBehavior")}</SectionTitle>
                <Row title={t("settings.agentPreset")} description={t("settings.agentPresetDesc")}>
                  <select
                    aria-label={t("settings.agentPreset")}
                    value={permissionPresetId(aiSettings.toolAllowance, aiSettings.autoApproveTools)}
                    onChange={(e) => {
                      const preset = PERMISSION_PRESETS.find((p) => p.id === e.currentTarget.value);
                      if (!preset) return;
                      onAiChange({
                        ...aiSettings,
                        toolAllowance: preset.toolAllowance,
                        autoApproveTools: preset.autoApproveTools,
                      });
                    }}
                    className="ui-select w-52"
                  >
                    {PERMISSION_PRESETS.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {t(preset.labelKey)}
                      </option>
                    ))}
                  </select>
                </Row>
                <div className="pb-2 pt-1">
                  <p className="mb-1.5 text-[12.5px] font-medium text-[var(--text-primary)]">{t("settings.systemPrompt")}</p>
                  <textarea
                    value={aiSettings.systemPrompt}
                    onChange={(e) => updateAi("systemPrompt", e.target.value)}
                    rows={4}
                    placeholder={t("settings.systemPh")}
                    className="w-full resize-none rounded-md border border-transparent bg-(--fill-1) px-2.5 py-2 text-[12.5px] leading-5 text-[var(--text-primary)] outline-none transition placeholder:text-[var(--text-faint)] focus:border-(--border-strong)"
                  />
                </div>
                <Row title={t("settings.systemPromptReset")} description={t("settings.systemPromptResetDesc")}>
                  <button
                    type="button"
                    onClick={() => updateAi("systemPrompt", DEFAULT_SETTINGS.systemPrompt)}
                    className="shrink-0 rounded-md bg-(--fill-1) px-2.5 py-1 text-[11px] text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
                  >
                    {t("settings.resetBtn")}
                  </button>
                </Row>
                <SectionTitle>{t("settings.toolCategories")}</SectionTitle>
                <p className="-mt-1 mb-1 text-[11px] leading-4 text-[var(--text-muted)]">
                  {t("settings.toolCategoriesDesc")}
                </p>
                {TOOL_CATEGORY_META.map((category) => {
                  const permissions = aiSettings.toolPermissions ?? DEFAULT_TOOL_PERMISSIONS;
                  return (
                    <Row
                      key={category.id}
                      title={t(category.labelKey)}
                      description={t(category.descKey)}
                    >
                      <Toggle
                        checked={permissions[category.id] !== false}
                        onChange={(v) =>
                          onAiChange({
                            ...aiSettings,
                            toolPermissions: { ...permissions, [category.id]: v },
                          })
                        }
                      />
                    </Row>
                  );
                })}
                <Row title={t("settings.agentRounds")} description={t("settings.agentRoundsDesc")}>
                  <Slider
                    value={settings.agentMaxToolRounds ?? 75}
                    min={10}
                    max={200}
                    step={5}
                    onChange={(v) => onChange({ agentMaxToolRounds: v })}
                  />
                </Row>
                <p className="pt-2 text-[10.5px] text-[var(--text-faint)]">
                  {t("settings.agentNote")}
                </p>
              </div>
            )}

            {section === "mcp" && (
              <div>
                <SectionTitle>{t("settings.mcpTitle")}</SectionTitle>
                <p className="pb-2 text-[11px] leading-4 text-[var(--text-muted)]">
                  {t("settings.mcpDesc")}
                </p>
                  <div className="flex flex-col gap-2 pb-2">
                    {/* Auto-discovery: pick up servers the user already configured
                        in Claude Desktop / Cursor / VS Code / Windsurf / .mcp.json. */}
                    <div className="rounded-md bg-(--fill-1) px-2.5 py-2">
                      <div className="flex items-center gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="text-[12px] font-medium text-[var(--text-primary)]">
                            {t("settings.mcpImportTitle")}
                          </p>
                          <p className="text-[10.5px] leading-4 text-[var(--text-muted)]">
                            {t("settings.mcpImportDesc")}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void scanForMcpServers()}
                          disabled={mcpScanBusy}
                          className="shrink-0 rounded-md bg-(--fill-1) px-2.5 py-1 text-[10.5px] text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)] disabled:opacity-50"
                        >
                          {mcpScanBusy ? t("settings.mcpScanning") : t("settings.mcpScan")}
                        </button>
                      </div>

                      {mcpDiscovered !== null && mcpDiscovered.length > 0 && (
                        <div className="mt-2 flex flex-col gap-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] text-[var(--text-faint)]">
                              {t("settings.mcpFound", { count: mcpDiscovered.length })}
                            </span>
                            <button
                              type="button"
                              onClick={importAllDiscovered}
                              className="rounded-md bg-(--fill-1) px-2.5 py-0.5 text-[10px] text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
                            >
                              {t("settings.mcpImportAll")}
                            </button>
                          </div>
                          {mcpDiscovered.map((d, i) => {
                            const fp = serverFingerprint(d.server);
                            const already = mcpServers.some((s) => serverFingerprint(s) === fp);
                            const done = already || mcpImported.includes(fp);
                            return (
                              <div
                                key={`${d.path}:${d.name}:${i}`}
                                className="flex items-center gap-2 rounded-md bg-(--bg-elevated) px-2 py-1.5"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5">
                                    <span className="truncate text-[11.5px] font-medium text-[var(--text-primary)]">
                                      {d.name}
                                    </span>
                                    <span className="shrink-0 rounded bg-(--fill-2) px-1 py-px text-[9px] uppercase tracking-wide text-[var(--text-faint)]">
                                      {d.server.transport}
                                    </span>
                                  </div>
                                  <div className="truncate text-[10px] text-[var(--text-faint)]">
                                    {describeServer(d.server)}
                                  </div>
                                  <div className="truncate text-[9.5px] text-[var(--text-faint)]" title={d.path}>
                                    {t("settings.mcpFrom", { app: d.app })}
                                  </div>
                                  {mcpDiscoveredTest[fp] && (
                                    <div
                                      className={`truncate text-[9.5px] ${
                                        mcpDiscoveredTest[fp] === "…"
                                          ? "text-[var(--text-muted)]"
                                          : mcpDiscoveredTest[fp].startsWith("✕")
                                            ? "text-[var(--danger)]"
                                            : "text-[var(--success)]"
                                      }`}
                                      title={mcpDiscoveredTest[fp]}
                                    >
                                      {mcpDiscoveredTest[fp]}
                                    </div>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  onClick={() => void testDiscoveredServer(d)}
                                  disabled={mcpDiscoveredTest[fp] === "…"}
                                  className="shrink-0 rounded-md bg-(--fill-1) px-2.5 py-1 text-[10px] text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)] disabled:opacity-40"
                                >
                                  {mcpDiscoveredTest[fp] === "…"
                                    ? t("settings.mcpTesting")
                                    : t("settings.mcpTest")}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => importDiscoveredServer(d)}
                                  disabled={done}
                                  className="shrink-0 rounded-md bg-(--fill-1) px-2.5 py-1 text-[10px] text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)] disabled:opacity-40"
                                >
                                  {done ? t("settings.mcpAdded") : t("settings.mcpImport")}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* No-config scan: installed apps, runtimes and running servers. */}
                    <div className="rounded-md bg-(--fill-1) px-2.5 py-2">
                      <div className="flex items-center gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="text-[12px] font-medium text-[var(--text-primary)]">
                            {t("settings.mcpMachineTitle")}
                          </p>
                          <p className="text-[10.5px] leading-4 text-[var(--text-muted)]">
                            {t("settings.mcpMachineDesc")}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void scanMachine()}
                          disabled={machineScanBusy}
                          className="shrink-0 rounded-md bg-(--fill-1) px-2.5 py-1 text-[10.5px] text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)] disabled:opacity-50"
                        >
                          {machineScanBusy
                            ? t("settings.mcpScanning")
                            : t("settings.mcpScanMachine")}
                        </button>
                      </div>

                      {machineScanError && (
                        <p className="mt-2 text-[10.5px] leading-4 text-[var(--danger)]">
                          {machineScanError}
                        </p>
                      )}

                      {machineScan && (
                        <div className="mt-2 flex flex-col gap-2">
                          <div>
                            <p className="text-[9px] uppercase tracking-wide text-[var(--text-faint)]">
                              {t("settings.mcpApps")}
                            </p>
                            <div className="mt-1 flex flex-wrap gap-1">
                              {machineScan.apps
                                .filter((app) => app.installed)
                                .map((app) => (
                                  <span
                                    key={app.id}
                                    className="rounded bg-(--fill-2) px-1.5 py-0.5 text-[9.5px] text-[var(--text-secondary)]"
                                  >
                                    {app.name}
                                  </span>
                                ))}
                              {machineScan.apps.every((app) => !app.installed) && (
                                <span className="text-[10px] text-[var(--text-muted)]">
                                  {t("settings.mcpNoApps")}
                                </span>
                              )}
                            </div>
                          </div>

                          <div>
                            <p className="text-[9px] uppercase tracking-wide text-[var(--text-faint)]">
                              {t("settings.mcpRuntimes")}
                            </p>
                            <div className="mt-1 flex flex-wrap gap-1">
                              {machineScan.runtimes.map((runtime) => (
                                <span
                                  key={runtime.id}
                                  title={runtime.path}
                                  className="rounded bg-(--fill-2) px-1.5 py-0.5 text-[9.5px] text-[var(--text-secondary)]"
                                >
                                  {runtime.name}
                                </span>
                              ))}
                              {machineScan.runtimes.length === 0 && (
                                <span className="text-[10px] text-[var(--text-muted)]">
                                  {t("settings.mcpNoRuntimes")}
                                </span>
                              )}
                            </div>
                          </div>

                          <div>
                            <p className="text-[9px] uppercase tracking-wide text-[var(--text-faint)]">
                              {t("settings.mcpRunning")}
                            </p>
                            {machineScan.servers.length === 0 ? (
                              <p className="mt-1 text-[10px] leading-4 text-[var(--text-muted)]">
                                {t("settings.mcpNoRunning")}
                              </p>
                            ) : (
                              machineScan.servers.map((server) => {
                                const already = mcpServers.some(
                                  (s) => s.transport === "http" && s.url === server.url
                                );
                                return (
                                  <div
                                    key={server.url}
                                    className="mt-1 flex items-center gap-2 rounded bg-(--bg-elevated) px-2 py-1.5"
                                  >
                                    <div className="min-w-0 flex-1">
                                      <div className="truncate text-[11px] font-medium text-[var(--text-primary)]">
                                        {server.serverName || server.url}
                                      </div>
                                      <div
                                        className="truncate text-[9.5px] text-[var(--text-faint)]"
                                        title={server.command}
                                      >
                                        {server.url} ·{" "}
                                        {t("settings.mcpTools", {
                                          count: server.tools.length,
                                          s: server.tools.length === 1 ? "" : "s",
                                        })}
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      disabled={already}
                                      onClick={() => addMachineServer(server)}
                                      className="shrink-0 rounded-md bg-(--fill-1) px-2.5 py-1 text-[10px] text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)] disabled:opacity-40"
                                    >
                                      {already
                                        ? t("settings.mcpAdded")
                                        : t("settings.mcpConnect")}
                                    </button>
                                  </div>
                                );
                              })
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    {mcpServers.length === 0 && (
                      <p className="text-[11px] leading-4 text-[var(--text-muted)]">
                        {t("settings.mcpEmpty")}
                      </p>
                    )}
                    {mcpServers.map((s) => (
                      <div key={s.id} className="flex items-center gap-2 rounded-md bg-(--fill-1) px-2.5 py-2">
                        <button
                          type="button"
                          onClick={() => toggleMcpServer(s.id)}
                          title={s.enabled ? t("settings.mcpDisable") : t("settings.mcpEnable")}
                          className={`relative h-4 w-7 shrink-0 rounded-full transition-colors ${
                            s.enabled ? "bg-(--accent)" : "bg-(--fill-3)"
                          }`}
                        >
                          <span
                            className={`absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all ${
                              s.enabled ? "left-[14px]" : "left-0.5"
                            }`}
                          />
                        </button>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className={`truncate text-[12px] font-medium ${s.enabled ? "text-[var(--text-primary)]" : "text-[var(--text-muted)]"}`}>
                              {s.name}
                            </span>
                            <span className="shrink-0 rounded bg-(--fill-2) px-1 py-px text-[9px] uppercase tracking-wide text-[var(--text-faint)]">
                              {s.transport}
                            </span>
                          </div>
                          <div className="truncate text-[10px] text-[var(--text-faint)]">{describeServer(s)}</div>
                          {mcpTest[s.id] && (
                            <div className={`truncate text-[10px] ${mcpTest[s.id].startsWith("✕") ? "text-[var(--danger)]" : "text-[var(--success)]"}`}>
                              {mcpTest[s.id]}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => void testMcpServer(s)}
                          title={t("settings.mcpTestTitle")}
                          className="shrink-0 rounded-md bg-(--fill-1) px-2.5 py-1 text-[10.5px] text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
                        >
                          {t("settings.mcpTest")}
                        </button>
                        <button
                          type="button"
                          onClick={() => removeMcpServer(s.id)}
                          aria-label={t("settings.mcpRemove", { name: s.name })}
                          className="shrink-0 rounded p-1 text-[var(--text-muted)] transition hover:bg-red-500/10 hover:text-[var(--danger)]"
                        >
                          <IoClose size={11} />
                        </button>
                      </div>
                    ))}
                    <SectionTitle>{t("settings.mcpAddManual")}</SectionTitle>
                    {/* Transport picker */}
                    <div className="flex items-center gap-1 self-start rounded-md bg-(--fill-1) p-0.5">
                      {(["http", "stdio"] as const).map((tr) => (
                        <button
                          key={tr}
                          type="button"
                          onClick={() => setMcpTransport(tr)}
                          className={`rounded px-2.5 py-1 text-[11px] transition ${
                            mcpTransport === tr
                              ? "bg-(--fill-2) text-[var(--text-primary)]"
                              : "text-[var(--text-muted)] hover:text-[var(--text-secondary)]"
                          }`}
                        >
                          {tr === "http" ? t("settings.mcpHttp") : t("settings.mcpStdio")}
                        </button>
                      ))}
                    </div>
                    <input
                      type="text"
                      value={mcpName}
                      onChange={(e) => setMcpName(e.target.value)}
                      placeholder={t("settings.mcpNamePh")}
                      spellCheck={false}
                      className="w-full rounded-md border border-transparent bg-(--fill-1) px-2.5 py-1.5 text-[12px] text-[var(--text-primary)] outline-none transition placeholder:text-[var(--text-faint)] focus:border-(--border-strong)"
                    />
                    {mcpTransport === "http" ? (
                      <>
                        <input
                          type="text"
                          value={mcpUrl}
                          onChange={(e) => setMcpUrl(e.target.value)}
                          placeholder={t("settings.mcpUrlPh")}
                          spellCheck={false}
                          className="w-full rounded-md border border-transparent bg-(--fill-1) px-2.5 py-1.5 text-[12px] text-[var(--text-primary)] outline-none transition placeholder:text-[var(--text-faint)] focus:border-(--border-strong)"
                        />
                        <input
                          type="text"
                          value={mcpHeaders}
                          onChange={(e) => setMcpHeaders(e.target.value)}
                           placeholder={t("settings.mcpHeadersPh")}
                          spellCheck={false}
                          className="w-full rounded-md border border-transparent bg-(--fill-1) px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-primary)] outline-none transition placeholder:text-[var(--text-faint)] focus:border-(--border-strong)"
                        />
                      </>
                    ) : (
                      <>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={mcpCommand}
                            onChange={(e) => setMcpCommand(e.target.value)}
                            placeholder={t("settings.mcpCmdPh")}
                            spellCheck={false}
                            className="min-w-0 flex-1 rounded-md border border-transparent bg-(--fill-1) px-2.5 py-1.5 text-[12px] text-[var(--text-primary)] outline-none transition placeholder:text-[var(--text-faint)] focus:border-(--border-strong)"
                          />
                          <input
                            type="text"
                            value={mcpArgs}
                            onChange={(e) => setMcpArgs(e.target.value)}
                             placeholder={t("settings.mcpArgsPh")}
                            spellCheck={false}
                            className="min-w-0 flex-[1.6] rounded-md border border-transparent bg-(--fill-1) px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-primary)] outline-none transition placeholder:text-[var(--text-faint)] focus:border-(--border-strong)"
                          />
                        </div>
                        <input
                          type="text"
                          value={mcpCwd}
                          onChange={(e) => setMcpCwd(e.target.value)}
                           placeholder={t("settings.mcpCwdPh")}
                          spellCheck={false}
                          className="w-full rounded-md border border-transparent bg-(--fill-1) px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-primary)] outline-none transition placeholder:text-[var(--text-faint)] focus:border-(--border-strong)"
                        />
                        <input
                          type="text"
                          value={mcpEnv}
                          onChange={(e) => setMcpEnv(e.target.value)}
                           placeholder={t("settings.mcpEnvPh")}
                          spellCheck={false}
                          className="w-full rounded-md border border-transparent bg-(--fill-1) px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-primary)] outline-none transition placeholder:text-[var(--text-faint)] focus:border-(--border-strong)"
                        />
                      </>
                    )}
                    {mcpError && (
                      <p className="text-[10.5px] leading-4 text-[var(--danger)]">{mcpError}</p>
                    )}
                    <button
                      type="button"
                      onClick={addMcpServer}
                      disabled={!mcpName.trim()}
                      className="self-start rounded-md bg-(--fill-1) px-3 py-1.5 text-[11px] font-medium text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {t("settings.mcpAdd")}
                    </button>
                  </div>
              </div>
            )}
            {section === "editor" && (
              <div>
                {/* <SectionTitle>{t("settings.mediaExport")}</SectionTitle> */}
                <Row title={t("settings.mediaCrf")} description={t("settings.mediaCrfDesc")}>
                  <Slider
                    value={settings.mediaVideoCrf ?? 20}
                    min={14}
                    max={34}
                    step={1}
                    onChange={(v) => onChange({ mediaVideoCrf: v })}
                  />
                </Row>
                <Row title={t("settings.mediaSpeed")} description={t("settings.mediaSpeedDesc")}>
                  <select
                    value={settings.mediaExportSpeed ?? 1}
                    onChange={(e) => onChange({ mediaExportSpeed: Number(e.target.value) })}
                    className="ui-select w-32"
                  >
                    {[0.5, 0.75, 1, 1.25, 1.5, 2].map((speed) => (
                      <option key={speed} value={speed}>{speed}×</option>
                    ))}
                  </select>
                </Row>
                <p className="pt-2 text-[10.5px] text-[var(--text-faint)]">
                  {t("settings.mediaNote")}
                </p>
              </div>
            )}

            {section === "files" && (
              <div>
                <SectionTitle>{t("settings.filesAutoSave")}</SectionTitle>
                <Row title={t("settings.filesAutoSaveRow")} description={t("settings.filesAutoSaveDesc")}>
                  <Toggle checked={settings.autoSave} onChange={(v) => onChange({ autoSave: v })} />
                </Row>
                {settings.autoSave && (
                  <Row title={t("settings.filesDelay")} description={t("settings.filesDelayDesc")}>
                    <Slider value={settings.autoSaveDelayMs} min={500} max={3000} step={250} unit="ms" onChange={(v) => onChange({ autoSaveDelayMs: v })} />
                  </Row>
                )}

                <SectionTitle>{t("settings.filesRecent")}</SectionTitle>
                {(
                  [
                    { key: "settings.filesRecentFiles", items: getRecentFiles(), clear: clearRecentFiles },
                    { key: "settings.filesRecentFolders", items: getRecentFolders(), clear: clearRecentFolders },
                  ] as const
                ).map(({ key, items, clear }) => (
                  <div key={`${key}-${recentsVersion}`} className="py-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[12.5px] font-medium text-[var(--text-primary)]">
                        {t(key)}
                        <span className="ml-1.5 text-[10.5px] font-normal text-[var(--text-faint)]">
                          {items.length}
                        </span>
                      </p>
                      <button
                        type="button"
                        disabled={items.length === 0}
                        onClick={() => {
                          clear();
                          setRecentsVersion((v) => v + 1);
                        }}
                        className="shrink-0 rounded-md bg-(--fill-1) px-2.5 py-1 text-[10.5px] text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)] disabled:opacity-40"
                      >
                        {t("settings.clearBtn")}
                      </button>
                    </div>
                    {items.length === 0 ? (
                      <p className="mt-1.5 text-[11px] text-[var(--text-faint)]">
                        {t("settings.filesNone")}
                      </p>
                    ) : (
                      <ul className="mt-2 flex flex-col gap-1">
                        {items.slice(0, 4).map((item) => (
                          <li
                            key={item}
                            title={item}
                            className="truncate rounded-md bg-(--fill-1) px-2.5 py-1.5 font-mono text-[10.5px] text-[var(--text-secondary)]"
                          >
                            {item}
                          </li>
                        ))}
                        {items.length > 4 && (
                          <li className="px-2.5 text-[10px] text-[var(--text-faint)]">
                            {t("settings.filesMore", { count: items.length - 4 })}
                          </li>
                        )}
                      </ul>
                    )}
                  </div>
                ))}

                <SectionTitle>{t("settings.filesPrivacy")}</SectionTitle>
                <Row title={t("settings.filesClear")} description={t("settings.filesClearDesc")}>
                  <button
                    type="button"
                    onClick={() => {
                      clearRecentFiles();
                      clearRecentFolders();
                      setRecentsVersion((v) => v + 1);
                    }}
                    className="shrink-0 rounded-md border border-(--border-strong) px-2.5 py-1 text-[11px] text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
                  >
                    {t("settings.clearBtn")}
                  </button>
                </Row>
              </div>
            )}
            {section === "plugins" && (
              <div>
                <PluginsPanel inline onOpenMcp={() => setSection("mcp")} />
              </div>
            )}
            {section === "shortcuts" && (() => {
              const q = shortcutQuery.trim().toLowerCase();
              const filtered = SHORTCUTS.filter(
                (s) =>
                  !q ||
                  `${s.keys} ${s.label} ${s.labelKey ? t(s.labelKey) : ""} ${s.group}`
                    .toLowerCase()
                    .includes(q),
              );
              const groups = (["General", "Chat", "Media editor"] as const)
                .map((group) => ({ group, items: filtered.filter((s) => s.group === group) }))
                .filter((g) => g.items.length > 0);
              return (
                <div>
                  <div className="relative mb-4">
                    <IoSearch className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-faint)]" />
                    <input
                      type="text"
                      value={shortcutQuery}
                      onChange={(e) => setShortcutQuery(e.target.value)}
                      placeholder={t("settings.searchShortcuts")}
                      spellCheck={false}
                      aria-label={t("settings.searchShortcuts")}
                      className="h-8 w-full rounded-md bg-(--fill-1) pl-8 pr-2.5 text-[12px] text-[var(--text-primary)] outline-none transition placeholder:text-[var(--text-faint)] focus:border-(--border-strong)"
                    />
                  </div>
                  {groups.length === 0 && (
                    <p className="py-8 text-center text-[11.5px] text-[var(--text-muted)]">
                      {t("settings.noShortcutMatch")}
                    </p>
                  )}
                  {groups.map(({ group, items }) => (
                    <div key={group}>
                      {/* <SectionTitle>{group}</SectionTitle> */}
                            <p className = "py-3"></p>

                      <div className="overflow-hidden rounded-lg border border-(--border)">
                        {items.map((s, i) => (
                          <div
                            key={s.keys}
                            className={`flex items-center justify-between gap-3 px-3 py-2.5 ${
                              i % 2 === 0 ? "bg-(--fill-1)" : ""
                            }`}
                          >
                            <span className="min-w-0 truncate text-[12px] text-[var(--text-secondary)]">
                              {s.labelKey ? t(s.labelKey) : s.label}
                            </span>
                            <span className="kbd shrink-0">{s.keys}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              );
            })()}

                
            {section === "dashboard" && (
              <div>
                <SectionTitle>{t("settings.dashToday")}</SectionTitle>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { label: t("settings.dashRequests"), value: usageSnapshot.today.requests },
                    { label: t("settings.dashInput"), value: usageSnapshot.today.input },
                    { label: t("settings.dashOutput"), value: usageSnapshot.today.output },
                  ].map((s) => (
                    <div
                      key={s.label}
                      className="relative overflow-hidden rounded-lg bg-(--fill-1) px-3 py-2.5"
                    >
                    
                      <p className="text-[9px] uppercase tracking-wide text-[var(--text-faint)]">
                        {s.label}
                      </p>
                      <p className="mt-0.5 text-[15px] font-semibold tabular-nums text-[var(--text-primary)]">
                        {formatTokens(s.value)}
                      </p>
                    </div>
                  ))}
                </div>

                <div className="mt-3 flex items-center justify-between gap-4 rounded-lg bg-(--fill-1) px-3.5 py-3">
                  <div className="min-w-0">
                    <p className="text-[10px] uppercase tracking-wide text-[var(--text-faint)]">
                      {t("settings.dashTotalTokens")}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                      {t("settings.dashTotalDesc")}
                    </p>
                  </div>
                  <p className="shrink-0 text-[16px] font-semibold tabular-nums text-[var(--text-primary)]">
                    {formatTokens(usageSnapshot.totalTokens)}
                  </p>
                </div>

                {(() => {
                  const todayTotal = usageSnapshot.today.input + usageSnapshot.today.output;
                  return (
                    <>
                      <SectionTitle>{t("settings.dashTokenShare")}</SectionTitle>
                      <div className="grid grid-cols-2 gap-2">
                        <TokenShareRing
                          label={t("settings.dashInput")}
                          tokens={usageSnapshot.today.input}
                          percent={todayTotal ? Math.round((usageSnapshot.today.input / todayTotal) * 100) : 0}
                          color="var(--accent)"
                        />
                        <TokenShareRing
                          label={t("settings.dashOutput")}
                          tokens={usageSnapshot.today.output}
                          percent={todayTotal ? Math.round((usageSnapshot.today.output / todayTotal) * 100) : 0}
                          color="var(--success)"
                        />
                      </div>
                    </>
                  );
                })()}

                {rateSettings.maxTokensPerDay > 0 && (() => {
                  const todayTotal = usageSnapshot.today.input + usageSnapshot.today.output;
                  const dailyLimit = rateSettings.maxTokensPerDay;
                  const dailyPct = Math.min(100, Math.round((todayTotal / dailyLimit) * 100));
                  const dailyRemaining = Math.max(0, dailyLimit - todayTotal);
                  return (
                    <>
                      <SectionTitle>{t("settings.dashBudget")}</SectionTitle>
                      <div className="rounded-lg bg-(--fill-0) px-3 py-2.5">
                        <div className="mb-1.5 flex items-center justify-between text-[10.5px]">
                          <span className="text-[var(--text-muted)]">
                            {t("settings.dashDailyBudget", {
                              used: formatTokens(todayTotal),
                              limit: formatTokens(dailyLimit),
                            })}
                          </span>
                          <span className="tabular-nums font-medium text-[var(--text-primary)]">
                            {dailyPct}%
                          </span>
                        </div>
                        <div className="h-2.5 w-full rounded-full bg-(--fill-0)">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{
                              width: `${dailyPct}%`,
                              backgroundColor: dailyPct >= 90 ? "var(--danger)" : dailyPct >= 75 ? "var(--warning)" : "var(--accent)",
                            }}
                          />
                        </div>
                        <div className="mt-1 text-[10px] text-[var(--text-faint)]">
                          {t("settings.dashRemaining", { remaining: formatTokens(dailyRemaining) })}
                        </div>
                      </div>
                    </>
                  );
                })()}
                <SectionTitle>{t("settings.dash7")}</SectionTitle>
                <TokenUsageChart
                  days={usageSnapshot.last7}
                  chartLabel={t("settings.dash7")}
                  totalLabel={t("settings.dashTotalTokens")}
                  emptyLabel={t("settings.dashEmpty")}
                />

                <SectionTitle>{t("settings.dashRates")}</SectionTitle>
                <Row title={t("settings.dashEnforce")} description={t("settings.dashEnforceDesc")}>
                  <Toggle
                    checked={rateSettings.enabled}
                    onChange={(v) => {
                      const next = { ...rateSettings, enabled: v };
                      setRateSettings(next);
                      void saveTokenRateSettings(next);
                    }}
                  />
                </Row>
                <Row title={t("settings.dashPerMin")} description={t("settings.dashPerMinDesc")}>
                  <input
                    type="number"
                    min={0}
                    step={1000}
                    value={rateSettings.maxTokensPerMinute}
                    onChange={(e) => {
                      const next = {
                        ...rateSettings,
                        maxTokensPerMinute: Math.max(0, Math.round(Number(e.target.value) || 0)),
                      };
                      setRateSettings(next);
                      void saveTokenRateSettings(next);
                    }}
                    className="w-24 rounded-md  bg-(--fill-1) px-2 py-1 text-right text-[11.5px] tabular-nums text-[var(--text-primary)] outline-none"
                  />
                </Row>
                <Row title={t("settings.dashPerDay")} description={t("settings.dashPerDayDesc")}>
                  <input
                    type="number"
                    min={0}
                    step={10000}
                    value={rateSettings.maxTokensPerDay}
                    onChange={(e) => {
                      const next = {
                        ...rateSettings,
                        maxTokensPerDay: Math.max(0, Math.round(Number(e.target.value) || 0)),
                      };
                      setRateSettings(next);
                      void saveTokenRateSettings(next);
                    }}
                    className="w-24 rounded-md bg-(--fill-1) px-2 py-1 text-right text-[11.5px] tabular-nums text-[var(--text-primary)] outline-none"
                  />
                </Row>

                <SectionTitle>{t("settings.dashRecent")}</SectionTitle>
                {usageSnapshot.recent.length === 0 ? (
                  <p className="text-[11.5px] text-[var(--text-muted)]">
                    {t("settings.dashEmpty")}
                  </p>
                ) : (
                  <div className="flex flex-col gap-1 rounded-lg">
                    {usageSnapshot.recent.slice(0, 8).map((r, i) => (
                      <div
                        key={`${r.at}-${i}`}
                        className="flex items-center justify-between gap-3 rounded-md border border-(--border) px-3 py-2 text-[11px]"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-[11.5px] text-[var(--text-primary)]">
                            {r.provider} · {r.model}
                          </p>
                          <p className="mt-0.5 text-[9.5px] text-[var(--text-faint)]">
                            {new Date(r.at).toLocaleString()}
                          </p>
                        </div>
                        <p className="shrink-0 text-right tabular-nums text-[var(--text-secondary)]">
                          <span className="text-[var(--success)]">↑ {formatTokens(r.input)}</span>
                          {" · "}
                          <span className="text-(--accent)">↓ {formatTokens(r.output)}</span>
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                <Row title={t("settings.dashReset")} description={t("settings.dashResetDesc")}>
                  <button
                    type="button"
                    onClick={() => {
                      void resetUsage();
                      setUsageTick((t) => t + 1);
                    }}
                    className="shrink-0 rounded-md px-2.5 py-1 text-[11px] text-[var(--text-secondary)] transition hover:bg-(--fill-3) bg-(--fill-1) hover:text-[var(--text-primary)]"
                  >
                    {t("settings.resetBtn")}
                  </button>
                </Row>

                <p className="pt-2 text-[10.5px] text-[var(--text-faint)]">
                  {t("settings.dashNote")} 
                </p>
              </div>
            )}

            {section === "data" && (
              <div>
                <SectionTitle>{t("settings.dataBackup")}</SectionTitle>
                <Row title={t("settings.dataExport")} description={t("settings.dataExportDesc")}>
                  <button
                    type="button"
                    onClick={() => {
                      exportSettingsSnapshot(settings, aiSettings);
                      alert(t("settings.exportedOk"));
                    }}
                    className="shrink-0 rounded-md border border-(--border-strong) px-2.5 py-1 text-[11px] text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
                  >
                    {t("settings.exportBtn")}
                    <></>
                  </button>
                </Row>

                <SectionTitle>{t("settings.dataCaches")}</SectionTitle>
                <Row title={t("settings.dataClearMcp")} description={t("settings.dataClearMcpDesc")}>
                  <button
                    type="button"
                    onClick={() => {
                      setMcpServers([]);
                      saveMcpServers([]);
                    }}
                    className="shrink-0 rounded-md px-2.5 py-1 text-[11px] text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
                  >
                    {t("settings.clearBtn")}
                  </button>
                </Row>
                <Row title={t("settings.dataClearRecents")} description={t("settings.dataClearRecentsDesc")}>
                  <button
                    type="button"
                    onClick={() => {
                      clearRecentFiles();
                      clearRecentFolders();
                    }}
                    className="shrink-0 rounded-md px-2.5 py-1 text-[11px] text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
                  >
                    {t("settings.clearBtn")}
                  </button>
                </Row>
                <Row title={t("settings.dataClearOverlay")} description={t("settings.dataClearOverlayDesc")}>
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        localStorage.removeItem("struct.replyOverlay");
                      } catch {
                        /* storage unavailable */
                      }
                    }}
                    className="shrink-0 rounded-md px-2.5 py-1 text-[11px] text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
                  >
                    {t("settings.resetBtn")}
                  </button>
                </Row>
                <Row title={t("settings.dataResetRating")} description={t("settings.dataResetRatingDesc")}>
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        localStorage.removeItem("rateUsTimestamp");
                      } catch {
                        /* storage unavailable */
                      }
                    }}
                    className="shrink-0 rounded-md px-2.5 py-1 text-[11px] text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
                  >
                    {t("settings.resetBtn")}
                  </button>
                </Row>

                <p className="pt-2 text-[10.5px] text-[var(--text-faint)]">
                  {signedIn
                    ? t("settings.dataSignedIn")
                    : t("settings.dataSignedOut")}
                </p>

                {signedIn && (
                  <>
                    <SectionTitle>{t("settings.dataCloud")}</SectionTitle>
                    <Row
                      title={t("settings.dataDelete")}
                      description={t("settings.dataDeleteDesc")}
                    >
                      <button
                        type="button"
                        disabled={cloudBusy}
                        onClick={async () => {
                          if (
                            !window.confirm(
                              t("settings.cloudConfirm")
                            )
                          ) {
                            return;
                          }
                          setCloudBusy(true);
                          setCloudMsg(null);
                          try {
                            await cloudSync.deleteAllCloudData();
                            setCloudMsg(t("settings.cloudDataDeleted"));
                          } catch (e) {
                            setCloudMsg(e instanceof Error ? e.message : String(e));
                          } finally {
                            setCloudBusy(false);
                          }
                        }}
                        className="shrink-0 rounded-md border border-red-400/40 px-2.5 py-1 text-[11px] text-[var(--danger)] transition hover:bg-red-400/10 disabled:opacity-40"
                      >
                        {cloudBusy ? t("settings.deleting") : t("settings.deleteBtn")}
                      </button>
                    </Row>
                  {cloudMsg && (
                      <p className="pt-1 text-[10.5px] leading-4 text-[var(--text-muted)]">{cloudMsg}</p>
                    )}
                  </>
                )}
              </div>
            )}

            {section === "about" && (
              <div>
                <div className="flex items-center gap-3 rounded-lg  bg-(--fill-0) p-4">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-(--border) bg-(--fill-1)">
                    <img src={appIcon} alt="Struct logo" className="h-full w-full object-contain" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[14px] font-medium text-[var(--text-primary)]">Struct</p>
                    <p className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
                      v1.19.0 · {window.neoDesktop ? t("settings.runtimeDesktop") : t("settings.runtimeWeb")}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-(--fill-2) px-2 py-0.5 text-[9.5px] uppercase tracking-[0.08em] text-[var(--text-faint)]">
                    {t("settings.aboutTagline")}
                  </span>
                </div>

                <SectionTitle>{t("settings.updates")}</SectionTitle>
                <Row title={t("settings.autoUpdate")} description={t("settings.autoUpdateDesc")}>
                  <Toggle
                    checked={settings.autoUpdateCheck !== false}
                    onChange={(v) => onChange({ autoUpdateCheck: v })}
                  />
                </Row>

                <SectionTitle>{t("settings.aboutDiagnostics")}</SectionTitle>
                <Row title={t("settings.aboutPlatform")} description={t("settings.aboutPlatformDesc")}>
                  <span className="rounded-md bg-(--fill-1) px-2 py-1 font-mono text-[10.5px] text-[var(--text-secondary)]">
                    {navigator.platform || t("settings.unknown")}
                  </span>
                </Row>
                <Row title={t("settings.aboutCopyDiag")} description={t("settings.aboutCopyDiagDesc")}>
                  <button
                    type="button"
                    onClick={() => void copyDiagnostics()}
                    className="shrink-0 rounded-md bg-(--fill-1) px-2.5 py-1 text-[11px] text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
                  >
                    {diagCopied ? t("settings.copied") : t("settings.copyBtn")}
                  </button>
                </Row>
{/* 
                <SectionTitle>{t("settings.aboutRelease")}</SectionTitle>
                <p className="text-[11.5px] leading-5 text-[var(--text-secondary)]">
                  {t("settings.aboutBetaNotice")}
                </p> */}
              <p className = "py-4">Credits to</p>
                <a
                  href="https://github.com/tashfeenahmed/freellmapi"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between rounded-md border border-(--border) px-3 py-2 text-[12px] text-[var(--text-secondary)] transition hover:bg-(--fill-1) hover:text-[var(--text-primary)]"
                >
                  FreeLLMAPI local model router bundled in the Struct itself
                  <IoOpenOutline size={11} />
                </a>
                <SectionTitle>{t("settings.aboutLinks")}</SectionTitle>
                <div className="flex flex-col gap-1">
                  {[
                    [t("settings.linkRepo"), "https://github.com/f-ai-labs/Struct"],
                    [t("settings.linkIssue"), "https://github.com/f-ai-labs/Struct/issues"],
                  ].map(([label, href]) => (
                    <a
                      key={href}
                      href={href}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between rounded-md border border-(--border) px-3 py-2 text-[12px] text-[var(--text-secondary)] transition hover:bg-(--fill-1) hover:text-[var(--text-primary)]"
                    >
                      {label}
                      <IoOpenOutline size={10} />
                    </a>
                  ))}
                </div>

           </div>
            )}
            </div>
          </div>
          {/* Footer */}
          <footer className="flex h-11 shrink-0 items-center justify-between border-t border-(--border) px-6">
            <span className="flex items-center gap-1.5 text-[10.5px] text-[var(--text-faint)]">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              {t("settings.changesInstant")}
            </span>
            <button
              type="button"
              onClick={() => onChange({ ...DEFAULT_UI_SETTINGS })}
              className="rounded-lg border border-(--border-strong) px-2.5 py-1 text-[11px] text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
            >
              {t("settings.resetAll")}
            </button>
          </footer>
        </div>
      </div>
    </div>
  );
}
