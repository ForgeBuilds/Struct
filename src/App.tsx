/*
 * Author: madhusudhan
 * Check the LICENSE in the GitHub repo (https://github.com/f-ai-labs/Struct) for more information on permissions to use this code.
 */
//author of this entire codebase is Madhusudhan thapa (madhusudhant207@gmail.com) and coding agents
// See LICENSE file in the project root for full license information.
//cant guarantee that this codebase is free of bugs or security vulnerabilities. Use at your own risk. The author is not responsible for any damage or loss caused by the use of this codebase.
//
//       last modified : 10/10/26
import { lazy, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, useCallback } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "./i18n";
import ChatHistorySidebar from "../components/ChatHistorySidebar.tsx";
import InfoPanel from "../components/InfoPanel";
import BrandMark from "../components/BrandMark";
import {
  Component as ContextWindowVisualizer,
  type TokenSegment,
} from "./components/ui/interactive-llm-token-context-window-visualizer";
import PrivacyPolicy from "../components/PrivacyPolicy.tsx";
import CommandPalette from "../components/CommandPalette";
//import StatusBar from "../components/StatusBar.tsx";
import Tab2 from "../components/Tab2.tsx";
import Markdown from "./components/Markdown";
//import BottomPanel, { type PanelTab } from "./components/BottomPanel";

import "./editor.css";
import type { AISettings, ChatSession, Message, MessageAttachment } from "./types";
import { DEFAULT_SETTINGS, DEFAULT_TOOL_PERMISSIONS } from "./types";
import BlurText from "../components/BlurText.tsx";
import {
  loadSettings,
  saveSettings,
  hasSavedSettings,
  loadSessions,
  saveSessions,
  loadSessionById,
  loadActiveSessionId,
  saveActiveSessionId,
} from "./store";
import {
  getCurrentUser,
  getProfile,
  onAuthChanged,
  handleOAuthRedirect,
  AUTH_CHANGED_EVENT,
  type NeoUser,
  type Profile as AccountProfile,
} from "./lib/auth";
import * as cloudSync from "./lib/cloudSync";
import { bootstrapAccountPlugins } from "./lib/pluginBootstrap";
import {
  checkForUpdate,
  dismissedUntil,
  setDismissedUntil,
  clearDismissedUntil,
  type UpdateCheckResult,
} from "./lib/updateCheck";
import UpdateNotification from "../components/UpdateNotification";
import QNA, { type QnaAnswer, type QnaQuestion } from "./utils/QNA";
import AIComposer from "./components/ui/ai-prompt-composer";
import BrowserPreview from "./components/BrowserPreview";
import MediaEditor from "./components/MediaEditor";
import AgentRelay from "./components/AgentRelay";
import CollaborativeTab from "./teamTabs/collaborativetab";
import {BorderBeam} from "border-beam";
import {
  getMediaEditorApi,
  requestOpenMediaEditor,
  subscribeMediaEditorOpen,
} from "./mediaEditorState";
import { aiEditImage, generateImageAny, generateVideoAny } from "./aiMedia";
import {
  contextLimitLabel,
  quickContextLimit,
  resolveContextLimit,
  type ContextLimitInfo,
} from "./contextLimits";
import { compactHistory, conserveAgentHistory } from "./historyCompaction";
import { normalizeBrowserPreviewUrl, type BrowserPreviewTab } from "./browserPreview";
import {
  buildAttachmentContext,
  expandCommand,
  pickFiles,
  pickFolder,
  SLASH_COMMANDS,
} from "./lib/attachments";
import { useDeepLinkAuth } from "./lib/deepLink";
import * as byok from "./lib/byok";
import { isSupabaseConfigured } from "./lib/supabase";
import { speechLanguage, transcriptionTarget } from "./speech";
import {
  getProviderSpec,
  buildAuthHeaders,
  markNoNativeTools,
  markNoVision,
  visionUnsupported,
  historyWithoutImages,
  looksLikeImageError,
  outputTokensForEffort,
  PROVIDER_OPTIONS,
  providerById,
} from "./providers";
import type { ProviderSpec } from "./providers";
import { brandForAgent } from "./agentBrand";
import type { ProviderId } from "./types";
import AgenticActivity from "./components/AgenticActivity";
import ReasoningPanel from "./components/ReasoningPanel";
import PermissionMenu from "./components/PermissionMenu";
import {
  AGENTIC_PROMPT,
  activityId,
  executeTool,
  formatToolResult,
  ingestNativeChunk,
  isDestructive,
  isToolName,
  nativeAccToCalls,
  parseToolCalls,
  stabilizeStreamingMarkdown,
  stripToolCalls,
  toolCategory,
  type NativeToolAcc,
  type ToolCall,
} from "./agentic";
import { getProjectContext } from "./projectIndex";
import { runSwarm } from "./swarm";
import type { AgenticActivity as AgenticActivityType } from "./agentic";
import type { FsEntry } from "./agentic";
import {
  loadMcpServers,
  listMcpTools,
  callMcpTool,
  formatMcpToolSchema,
  type McpToolEntry,
} from "./mcp";
import { computeLineDiff } from "./diff";
import { checkRateLimit, estimateTokens, recordUsage } from "./tokenUsage";
import { resolveFsPath } from "./agentic";
import { ensureOllamaReady, listLocalModels, resolveOllamaModelName, type LocalModelSelection } from "./localModels";
import { startServer as startLlamaCppServer } from "./llamacpp";
import type { SectionId } from "./components/SettingsPanel";
import {
  applyUiSettings,
  DEFAULT_UI_SETTINGS,
  getRecentFiles,
  getRecentFolders,
  loadUiSettings,
  pushRecentFile,
  pushRecentFolder,
  saveUiSettings,
  type UiSettings,
} from "./uiSettings";
import { getActiveLanguage, setActiveLanguage } from "./i18n";
import { IoAlertSharp, /*IoBarChartOutline, IoBugOutline*/ IoCheckmark, IoCopyOutline, IoDesktopOutline, IoFolderOutline, /*IoSparkles*/ /*IoTerminal,*/ IoThumbsDownSharp, IoThumbsUpSharp, /*IoInformation*/ } from "react-icons/io5";
import { shortPath } from "./utils";
import { providerFetch as platformFetch } from "./providerConnection";
// import { IoStop } from "react-icons/io5";
const SettingsPanel = lazy(() => import("./components/SettingsPanel"));
import { invoke, listen, isNativeRuntime, saveDialog, openDialog } from "./native";
type JsonDict = Record<string, unknown>;

/** An open file in the chat's built-in viewer (the whole editor lives here now). */
interface EditorTab {
  path: string;
  content: string;
  dirty: boolean;
}


/** Newline character (avoids escape-sequence issues in generated code). */
const NL = String.fromCharCode(10);

/* Quick-Action presets removed as requested */


/** Result of one streaming round: visible text + any native tool calls. */
interface StreamRoundResult {
  text: string;
  nativeCalls: ToolCall[];
  /** Exact prompt (input) tokens the provider reported for this round — i.e. the
   *  true size of the context that was sent (system prompt + full history +
   *  tool schemas). `0` when the provider returned no usage counters. */
  usageIn?: number;
}

function truncateToolOutput(output: string): string {
  if (output.length <= MAX_TOOL_OUTPUT) return output;
  const head = Math.floor(MAX_TOOL_OUTPUT * 0.6);
  const tail = MAX_TOOL_OUTPUT - head;
  const omitted = output.length - head - tail;
  return (
    output.slice(0, head) +
    `${NL}[... output truncated — ${omitted} characters omitted ...]${NL}` +
    output.slice(output.length - tail)
  );
}

const MAX_TOOL_OUTPUT = 24000;


const sendFeedback = (feedback: "good" | "bad" | "report") => {
  const subject = encodeURIComponent("Struct Feedback");
  const body = encodeURIComponent(`Feedback: ${feedback}`);

  window.location.href =
    `mailto:madhusudhant207@gmail.com?subject=${subject}&body=${body}`;
};

/** Strip Electron's `Error invoking remote method …` wrapper so the composer
 *  shows the actual reason from the main process. */
function cleanNativeError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  const match = raw.match(/Error invoking remote method '[^']+':\s*(?:Error:\s*)?([\s\S]*)$/);
  return (match ? match[1] : raw).trim();
}

function sanitizeHistory(msgs: Message[]): Message[] {
  const out: Message[] = [];
  for (const m of msgs) {
    const hasNativeCalls = !!(m.toolCalls && m.toolCalls.length > 0);
    if (m.role === "assistant" && m.content.trim().length === 0 && !hasNativeCalls) continue;
    const last = out[out.length - 1];
    if (
      last &&
      last.role === m.role &&
      !(last.toolCalls && last.toolCalls.length > 0) &&
      !hasNativeCalls
    ) {
      last.content = `${last.content}
${m.content}`.trim();
      if (m.context) {
        last.context = last.context ? `${last.context}\n\n${m.context}` : m.context;
      }
      if (m.attachments?.length) {
        last.attachments = [...(last.attachments ?? []), ...m.attachments];
      }
    } else {
      out.push({ ...m });
    }
  }
  return out;
}

function restoreSessionActivities(
  activities: AgenticActivityType[] | undefined,
  messages: Message[],
): AgenticActivityType[] {
  if (!activities?.length) return [];
  const history = sanitizeHistory(messages);
  let lastAssistantIndex = history.findLastIndex((message) => message.role === "assistant");
  if (lastAssistantIndex < 0) lastAssistantIndex = Math.max(0, history.length - 1);
  return activities.map((activity) => {
    const index = activity.messageIndex;
    if (index == null || history[index]?.role !== "assistant") {
      return { ...activity, messageIndex: lastAssistantIndex };
    }
    return activity;
  });
}

function generateSessionId(): string {
  return `chat_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function deriveTitle(messages: Message[]): string {
  const firstUser = messages.find((m) => m.role === "user");
  if (!firstUser) return "Untitled chat";
  const text = firstUser.content.trim();
  return text.length > 50 ? text.slice(0, 50) + "…" : text;
}

const SHARED_WS_KEY = "neo.ide.workspaceRoot";

/** Parse a PromptBar model key of the form `providerId:modelName`
 *  (e.g. `"openai:gpt-4o"`) back into its provider + model. Returns `null` when
 *  the key is malformed or names a provider we don't know, so callers can no-op
 *  instead of switching the app to a bogus provider. */
function parseProviderKey(key: string): { provider: ProviderId; model: string } | null {
  const idx = key.indexOf(":");
  if (idx <= 0) return null;
  const provider = key.slice(0, idx) as ProviderId;
  if (!PROVIDER_OPTIONS.some((p) => p.id === provider)) return null;
  return { provider, model: key.slice(idx + 1).trim() };
}
/** Resolved once per process — the Rust side reports the version this binary
 *  was built as, so it cannot change while the app is running. */
const APP_VERSION = isNativeRuntime()
  ? invoke<string>("get_app_version").catch(() => "0.0.0")
  : Promise.resolve("0.0.0");

/** Known context-window sizes by model-family substring (first match wins). */
/** Small icon used on the welcome-screen action cards. */
// function CardIcon({ name }: { name: string }) {
//   const cls = "shrink-0 opacity-60";
//   const color = "var(--accent)";
//   switch (name) {
//     case "folder":
//       return <IoFolderOutline size={13} className={cls} color={color} />;
//     case "chart":
//       return <IoBarChartOutline size={13} className={cls} color={color} />;
//     case "bug":
//       return <IoBugOutline size={13} className={cls} color={color} />;
//     default:
//       return <IoSparkles size={13} className={cls} color={color} />;
//   }
// }

function formatTokens(n: number): string {
  // Context sizes are powers of two in practice: show 32768 as "32k" and
  // 131072 as "128k" (binary), falling back to decimal for odd values.
  if (n >= 1_048_576 && n % 1_048_576 === 0) return `${n / 1_048_576}M`;
  if (n >= 1024 && n % 1024 === 0) return `${n / 1024}k`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  return n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n);
}

/** Rough input price per 1M tokens, by model family. Estimates only — powers
 *  the context visualizer's cost readout, not billing. */
function estimateInputPricePerMillion(model: string): number {
  const m = model.toLowerCase();
  if (/opus/.test(m)) return 15;
  if (/gpt-4\.1|gpt-4o|gpt-4-turbo|o[134]/.test(m)) return 2.5;
  if (/haiku/.test(m)) return 0.8;
  if (/claude|sonnet/.test(m)) return 3;
  if (/gemini|gemma/.test(m)) return 1.25;
  if (/deepseek/.test(m)) return 0.27;
  if (/grok/.test(m)) return 3;
  if (/qwen/.test(m)) return 0.4;
  if (/mistral|mixtral|codestral/.test(m)) return 0.5;
  if (/llama|ollama|llamacpp|local/.test(m)) return 0;
  return 3;
}

/** Small ghost icon-button used in the assistant message action row.
 *  Shows a transient checkmark after a click instead of any dialog. */
function MessageAction({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        onClick();
        setDone(true);
        window.setTimeout(() => setDone(false), 1200);
      }}
      title={label}
      aria-label={label}
      className={`flex h-6 w-6 items-center justify-center rounded-md transition-colors ${
        done
          ? "text-[var(--success)]"
          : "text-[var(--text-muted)] hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
      }`}
    >
      {done ? (
        <IoCheckmark size={13} />
      ) : (
        children
      )}
    </button>
  );
}

interface SwarmAgentView {
  id: string;
  name: string;
  task?: string;
  status: "running" | "done" | "failed";
  tools: number;
  desktop?: string;
}

/** Keep only the newest screenshot payloads and hidden attachment context. */
function pruneTransientPayloads(messages: Message[]): Message[] {
  let imagesKept = 0;
  let contextsKept = 0;
  let changed = false;
  const out = [...messages];
  for (let index = out.length - 1; index >= 0; index -= 1) {
    const message = out[index];
    const hasImages = Boolean(message.images?.length);
    const hasContext = Boolean(message.context);
    if (!hasImages && !hasContext) continue;
    if (hasImages) imagesKept += 1;
    if (hasContext) contextsKept += 1;
    const dropImages = hasImages && imagesKept > 3;
    // Attachment contents are large; keep enough recent ones for follow-ups.
    const dropContext = hasContext && contextsKept > 20;
    if (dropImages || dropContext) {
      out[index] = {
        ...message,
        ...(dropImages ? { images: undefined } : {}),
        ...(dropContext ? { context: undefined } : {}),
      };
      changed = true;
    }
  }
  return changed ? out : messages;
}

/** A message sent while the agent was busy; delivered when the run ends. */
interface QueuedMessage {
  id: string;
  text: string;
  context?: string;
  attachments?: MessageAttachment[];
}

export default function App() {
  // const [onOpenTerminal, setOpenTerminal] = useState(false);
  // Which tab of the bottom dock is visible (terminal/problems/debug/…).
  // const [panelTab, setPanelTab] = useState<PanelTab>("terminal");
  const [historySidebarOpen, setHistorySidebarOpen] = useState(
    () => typeof window !== "undefined" && window.innerWidth >= 1280,
  );
  const [infoPanelOpen, setInfoPanelOpen] = useState(false);
  const [privacyPolicyOpen, setPrivacyPolicyOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  /** Context-window visualizer popover (click the Context pill to open). */
  const [ctxPanelOpen, setCtxPanelOpen] = useState(false);
  // Show the mobile promo on every app launch; dismissal only hides it until
  // this App instance is closed.
  const [PROMOpen, setPROMOpen] = useState(true);
  const [Tab2Open, setTab2Open] = useState(() => {
    // Nudge the rating dialog once a month.
    const ONE_MONTH_MS = 30 * 24 * 60 * 60 * 1000;
    const lastDismissed = localStorage.getItem("rateUsTimestamp");
    return !lastDismissed || Date.now() - Number(lastDismissed) > ONE_MONTH_MS;
  });
  const { t } = useTranslation();
  // In-app update notification banner (from GitHub releases check).
  const [updateNotification, setUpdateNotification] = useState<{
    result: UpdateCheckResult;
    dismissedAt: number | null;
  } | null>(null);
  /** Feedback for manual "Check for Updates…" runs. */
  const [updateStatus, setUpdateStatus] = useState<string | null>(null);
  useEffect(() => {
    if (!updateStatus) return;
    const timer = window.setTimeout(() => setUpdateStatus(null), 4500);
    return () => window.clearTimeout(timer);
  }, [updateStatus]);

  /** Ask the releases feed whether a newer build exists and surface the banner
   *  when one does. `force` clears any earlier dismissal, so a manual
   *  "Help → Check for Updates…" always re-prompts. Wrapped in `useCallback`
   *  so the startup effect below can depend on it without re-firing. */
  const runUpdateCheck = useCallback(async (force: boolean) => {
    if (!isNativeRuntime()) {
      if (force) setUpdateStatus(t("update.desktopOnly"));
      return;
    }
    try {
      if (force) clearDismissedUntil();
      const current = await APP_VERSION;
      if (force) setUpdateStatus(t("update.checking"));
      const result = await checkForUpdate(current);
      console.info("[update]", current, result.latestVersion, result.error ?? "ok");
      if (!result.isUpdateAvailable) {
        setUpdateNotification(null);
        if (force) {
          setUpdateStatus(
            result.error
              ? result.stale
                ? t("update.stale")
                : t("update.checkFailed")
              : t("update.upToDate", { version: current }),
          );
        }
        return;
      }
      if (force) setUpdateStatus(null);
      // A release the user already dismissed stays hidden until something
      // newer ships — otherwise the banner would nag on every launch.
      const dismissed = force ? null : dismissedUntil();
      if (dismissed && dismissed === result.latestVersion) return;
      setUpdateNotification({ result, dismissedAt: Date.now() });
    } catch {
      // Best-effort: a failed check leaves the previous state untouched.
      if (force) setUpdateStatus(t("update.checkFailed"));
    }
  }, [t]);

  // One background check on startup so the banner shows up on its own —
  // the user should not have to go looking in the Help menu for it.
  // Gated on the "Check for updates automatically" preference and deferred
  // until settings are restored (see the uiSettings effect below).

  /** Hide the banner and remember the version, so this release does not
   *  prompt again until a newer one is published. */
  const handleDismissUpdate = useCallback(() => {
    if (updateNotification) {
      setDismissedUntil(updateNotification.result.latestVersion);
    }
    setUpdateNotification(null);
  }, [updateNotification]);

  const [message, setMessage] = useState("");
  const effortTokensRef = useRef(outputTokensForEffort("Medium"));
  const [messages, setMessages] = useState<Message[]>([]);
  // Messages typed while the agent is busy. They are sent in order once the
  // current run finishes, so a follow-up never interrupts the work.
  const [queuedMessages, setQueuedMessages] = useState<QueuedMessage[]>([]);
  const queuedIdRef = useRef(0);
  // Screenshots are only needed for the most recent rounds. Keeping every
  // historical image in memory was ballooning long computer-use sessions
  // into gigabytes, so prune all but the newest few after each update.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- prune transient payloads after each update
    setMessages((prev) => pruneTransientPayloads(prev));
  }, [messages]);
  // Continuous voice conversation: listen → transcribe → send → speak → listen.
  const [voiceMode, setVoiceMode] = useState(false);
  const voiceModeRef = useRef(false);
  const voiceStreamRef = useRef<MediaStream | null>(null);
  const voiceRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceChunksRef = useRef<Blob[]>([]);
  const voiceBusyRef = useRef(false);
  const messagesRef = useRef<Message[]>([]);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  // Exact prompt-token count the provider reported for the most recent round of
  // THIS conversation (0 = not measured yet → fall back to the char estimate).
  // Kept in component state, so it survives switching provider/model mid-chat.
  const [ctxReported, setCtxReported] = useState(0);
  const [settings, setSettings] = useState<AISettings>(DEFAULT_SETTINGS);
  const [restored, setRestored] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  /** Latest active id for async session loads (avoids clobbering a switch). */
  const activeSessionIdRef = useRef<string | null>(null);
  // Keep only the active chat and the two most recent ones fully in memory.
  // Unloaded sessions stay on disk and are read back when opened.
  useEffect(() => {
    if (!activeSessionId) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- unload inactive sessions from memory
    setSessions((prev) => {
      let changed = false;
      const keep = new Set(
        [...prev]
          .sort((a, b) => b.updatedAt - a.updatedAt)
          .slice(0, 3)
          .map((session) => session.id),
      );
      keep.add(activeSessionId);
      const next = prev.map((session) => {
        if (keep.has(session.id) || session.messagesLoaded === false || session.messages.length === 0) {
          return session;
        }
        // Let the debounced save land before dropping the in-memory copy.
        if (Date.now() - session.updatedAt < 5000) return session;
        changed = true;
        return {
          ...session,
          messagesLoaded: false,
          messageCount: session.messages.length,
          messages: [],
        };
      });
      return changed ? next : prev;
    });
  }, [activeSessionId]);

  // --- Account (Supabase) state ---
  const [account, setAccount] = useState<NeoUser | null>(null);
  const [accountProfile, setAccountProfile] = useState<AccountProfile | null>(null);
  const [accountLoading, setAccountLoading] = useState(isSupabaseConfigured);
  const signedIn = !!account;
  /** updatedAt of the last cloud push per chat id — avoids re-uploading unchanged chats. */
  const cloudPushedAtRef = useRef<Map<string, number>>(new Map());
  const [activities, setActivities] = useState<AgenticActivityType[]>([]);
  const [pendingApproval, setPendingApproval] =
    useState<AgenticActivityType | null>(null);
  /** Live swarm roster for the Agent Relay card (filled by runSwarm events). */
  const [swarmAgents, setSwarmAgents] = useState<SwarmAgentView[]>([]);
  const [swarmSelected, setSwarmSelected] = useState("");
  // Clarifying question the agent is waiting on (rendered by <QNA>).
  const [pendingQuestion, setPendingQuestion] = useState<QnaQuestion | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  // Resolver for the pending destructive-tool approval dialog.
  const approvalRef = useRef<{
    id: string;
    tool: string;
    resolve: (approved: boolean) => void;
  } | null>(null);
  /** Tools the user allowed for the rest of this session via the approval gate. */
  const sessionApprovedToolsRef = useRef<Set<string>>(new Set());
  // Resolver for the pending ask_user question.
  const questionRef = useRef<{
    id: string;
    resolve: (answer: QnaAnswer | null) => void;
  } | null>(null);
  const MAX_CHECKPOINTS = 2;

  // Keep greetings lightweight, but leave tools enabled for every substantive
  // request. A keyword classifier cannot reliably recognize phrasing such as
  // "look at this", "can you access tools?", or provider-specific tasks.
  const shouldUseAgenticMode = (text: string): boolean => {
    if (/^(?:hi|hey|hello|yo|thanks|thank you|good morning|good afternoon|good evening|ok|okay|cool|nice)[!.?,\s]*$/i.test(text)) {
      return false;
    }
    return true;
  };

  // The active streaming request's abort controller, so we can cancel it.
  const streamControllerRef = useRef<AbortController | null>(null);
  // Mutable hold of the assistant text being streamed in (avoids closures capturing stale state).
  const streamedContentRef = useRef("");
  const streamRenderRef = useRef<{ pending: string; timer: number | null }>({
    pending: "",
    timer: null,
  });
  // Raw (unstripped) assistant text of the round being streamed. The visible
  // text is derived from it, but the derivation (stripping tool-call markup)
  // is far too expensive to run on every delta — see scheduleStreamingAssistantContent.
  const streamRawRef = useRef("");
  // Offset in the raw stream where the current round's answer begins. Earlier
  // rounds ended in tool calls, so their narration is reasoning, not answer:
  // the visible answer area only shows text from this offset on.
  const answerStartRef = useRef(0);
  // Identifies the current streaming run. A previous run that is still
  // unwinding must not flush its pending text into the next run's bubble.
  const streamRunRef = useRef(0);
  const mountedRef = useRef(true);
  // Whether the user is scrolled near the bottom (auto-follow).
  const autoScrollRef = useRef(true);
  // Late-bound so the Ctrl+Shift+O shortcut always calls the current closure.
  const openWorkspaceRef = useRef<() => void>(() => {});
  // Default working directory when no folder is open: the user's home dir.
  // Fetched once from the native layer (null in plain-browser dev mode) so
  // the agent can list/read/search and run commands anywhere the user asks,
  // without first opening a folder inside the app.
  const [homeRoot, setHomeRoot] = useState<string | null>(null);
  // Workspace root shared with the IDE window via a persisted localStorage key.
  // Do not read `homeRoot` in this initializer: it is populated asynchronously
  // below, and referencing its state binding before its declaration throws a
  // production-only TDZ error during the first App render.
  const [workspaceRoot, setWorkspaceRoot] = useState<string | null>(() =>
    localStorage.getItem(SHARED_WS_KEY) || null
  );
  useEffect(() => {
    let cancelled = false;
    void invoke<string>("home_dir")
      .then((h) => {
        if (!cancelled && typeof h === "string" && h) setHomeRoot(h);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  // A saved workspace takes precedence. If there isn't one, use the native
  // home directory once it arrives instead of trying to read it during render.
  useEffect(() => {
    if (!homeRoot) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- adopt the asynchronously discovered home directory once
    setWorkspaceRoot((current) => current ?? homeRoot);
  }, [homeRoot]);
  // --- Context menu (top-left): workspace folder list + pinned files ---
  const [contextEntries, setContextEntries] = useState<FsEntry[]>([]);
  const [pinnedPaths, setPinnedPaths] = useState<string[]>([]);

  // Load the workspace folder listing for the Context menu when the root changes.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!workspaceRoot) {
        setContextEntries([]);
        return;
      }
      try {
        const entries = await invoke<FsEntry[]>("fs_list_dir", { path: workspaceRoot });
        if (cancelled) return;
        const sorted = [...entries].sort((a, b) =>
          a.is_dir !== b.is_dir ? (a.is_dir ? -1 : 1) : a.name.localeCompare(b.name)
        );
        setContextEntries(sorted.slice(0, 60));
      } catch {
        if (!cancelled) setContextEntries([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [workspaceRoot]);

  /** Toggle a file's pin in the agent's context (Context menu). */
  const togglePinFile = (path: string) => {
    setPinnedPaths((prev) =>
      prev.includes(path) ? prev.filter((p) => p !== path) : [...prev, path]
    );
  };
  const [editorTabs, setEditorTabs] = useState<EditorTab[]>([]);
  const [activeEditorPath, setActiveEditorPath] = useState<string | null>(null);
  const [mainView, setMainView] = useState<"chat" | "browser" | "media" | "swarm" | "teams">("chat");
  const swarmRunning = swarmAgents.filter((agent) => agent.status === "running").length;
  const selectedSwarmAgent =
    swarmAgents.find((agent) => agent.id === swarmSelected) ?? null;
  // Chat / Browser / Editor switcher dropdown (portalled, so no stacking or
  // clipping issues from the header layout).
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const viewBtnRef = useRef<HTMLButtonElement | null>(null);
  const [viewMenuPos, setViewMenuPos] = useState<{ top: number; left: number } | null>(null);
  const [browserTabs, setBrowserTabs] = useState<BrowserPreviewTab[]>([]);
  const [activeBrowserTabId, setActiveBrowserTabId] = useState<string | null>(null);
  /** Generative edit of the open editor image: snapshot → cloud model →
   *  save as a NEW file → reopen it in the editor. Shared by the editor's
   *  AI panel and the agent's media_ai_edit tool. */
  const aiEditOpenMedia = useCallback(
    async (prompt: string, model?: string): Promise<string> => {
      const api = getMediaEditorApi();
      const cur = api?.getState();
      if (!api || !cur) throw new Error("Open an image in the Media Editor first.");
      if (cur.kind !== "image") throw new Error("AI edits work on images, not videos.");
      const snap = await api.snapshotDataUrl();
      if (!snap) throw new Error("Could not read the current canvas.");
      const result = await aiEditImage(settings, snap, prompt, model);
      const target = cur.path.replace(/\.[^.]+$/, `.ai-${Date.now()}.png`);
      await invoke("fs_write_file_base64", { path: target, dataUrl: result.dataUrl });
      requestOpenMediaEditor(target);
      return target;
    },
    [settings],
  );
  /** Generate media with whichever backend is connected, save it, and open it
   *  in the Media Editor. Shared by the editor's AI panel and the agent's
   *  media_generate tool. */
  const generateOpenMedia = useCallback(
    async (args: {
      kind: "image" | "video";
      prompt: string;
      model?: string;
      imageUrl?: string;
      duration?: number;
    }): Promise<{ path?: string; dataUrl?: string; note?: string }> => {
      if (args.kind === "image") {
        const r = await generateImageAny(settings, args.prompt, args.model);
        const rawDir = workspaceRoot || (await invoke<string>("home_dir").catch(() => ""));
        const dir = typeof rawDir === "string" && rawDir ? rawDir : ".";
        const sep = dir.includes("\\") ? "\\" : "/";
        const target = `${dir}${sep}generated${sep}gen-${Date.now()}.png`;
        await invoke("fs_write_file_base64", { path: target, dataUrl: r.dataUrl });
        requestOpenMediaEditor(target);
        return { path: target, dataUrl: r.dataUrl, note: `Image generated with ${r.model}.` };
      }
      const r = await generateVideoAny(settings, args.prompt, {
        model: args.model,
        imageUrl: args.imageUrl,
        duration: args.duration,
      });
      requestOpenMediaEditor(r.path);
      return { path: r.path, note: `Video generated with ${r.model}.` };
    },
    [settings, workspaceRoot],
  );
  const openBrowserPreview = useCallback((input: string) => {
    const url = normalizeBrowserPreviewUrl(input);
    const id = crypto.randomUUID();
    setBrowserTabs((tabs) => [...tabs, { id, url }]);
    setActiveBrowserTabId(id);
    setMainView("browser");
    return `Opened ${url} in the in-app browser.`;
  }, []);
  const navigateBrowserTab = useCallback((id: string, url: string) => {
    const normalized = normalizeBrowserPreviewUrl(url);
    setBrowserTabs((tabs) => tabs.map((tab) => (tab.id === id ? { ...tab, url: normalized } : tab)));
  }, []);
  const closeBrowserTab = useCallback((id: string) => {
    const index = browserTabs.findIndex((tab) => tab.id === id);
    const next = browserTabs.filter((tab) => tab.id !== id);
    setBrowserTabs(next);
    if (activeBrowserTabId === id) {
      setActiveBrowserTabId(next[Math.max(0, index - 1)]?.id ?? next[0]?.id ?? null);
    }
    if (next.length === 0) setMainView("chat");
  }, [activeBrowserTabId, browserTabs]);

  // Agent (media_editor_open) asks to show the media editor: switch views
  // only when nothing is already open in it (never yank mid-edit).
  useEffect(
    () =>
      subscribeMediaEditorOpen(() => {
        if (!getMediaEditorApi()?.getState()) setMainView("media");
      }),
    [],
  );
  // Close the view dropdown on scroll/resize/Escape so it never detaches
  // from its button (it is fixed-positioned under the header).
  useEffect(() => {
    if (!viewMenuOpen) return;
    const close = () => setViewMenuOpen(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [viewMenuOpen]);
  const [dismissedReplyIdx, setDismissedReplyIdx] = useState<number | null>(null);
  // Agent-reply overlay geometry: null = anchored default above the dock.
  // Draggable by its header, resizable from the corner grip, persisted.
  const [replyBox, setReplyBox] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(() => {
    try {
      const raw = localStorage.getItem("struct.replyOverlay");
      if (raw) {
        const p = JSON.parse(raw) as { left?: unknown; top?: unknown; width?: unknown; height?: unknown };
        if (
          typeof p.left === "number" &&
          typeof p.top === "number" &&
          typeof p.width === "number" &&
          typeof p.height === "number"
        ) {
          return { left: p.left, top: p.top, width: p.width, height: p.height };
        }
      }
    } catch {
      /* storage unavailable: default anchor */
    }
    return null;
  });
  useEffect(() => {
    try {
      if (replyBox) localStorage.setItem("struct.replyOverlay", JSON.stringify(replyBox));
      else localStorage.removeItem("struct.replyOverlay");
    } catch {
      /* storage unavailable */
    }
  }, [replyBox]);
  const replyPanelRef = useRef<HTMLDivElement | null>(null);
  const replyHostRef = useRef<HTMLDivElement | null>(null);
  const replyDragRef = useRef<{
    kind: "move" | "resize";
    startX: number;
    startY: number;
    left: number;
    top: number;
    w: number;
    h: number;
  } | null>(null);
  const startReplyDrag =
    (kind: "move" | "resize") =>
    (e: React.PointerEvent) => {
      if (kind === "move" && (e.target as HTMLElement).closest("button")) return;
      const panel = replyPanelRef.current;
      const host = replyHostRef.current;
      if (!panel || !host) return;
      const pr = panel.getBoundingClientRect();
      const hr = host.getBoundingClientRect();
      replyDragRef.current = {
        kind,
        startX: e.clientX,
        startY: e.clientY,
        left: pr.left - hr.left,
        top: pr.top - hr.top,
        w: pr.width,
        h: pr.height,
      };
      try {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      } catch {
        /* synthetic pointer: bubbling still tracks */
      }
    };
    //drag function for the chatbox inside the media editor
  const moveReplyDrag = (e: React.PointerEvent) => {
    const d = replyDragRef.current;
    const host = replyHostRef.current;
    if (!d || !host) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (d.kind === "move") {
      setReplyBox({
        left: Math.max(-60, Math.min(d.left + dx, Math.max(0, host.clientWidth - 120))),
        top: Math.max(-host.clientHeight, Math.min(d.top + dy, Math.max(0, host.clientHeight - 40))),
        width: d.w,
        height: d.h,
      });
    } else {
      setReplyBox({
        left: d.left,
        top: d.top,
        width: Math.max(260, Math.min(d.w + dx, 760)),
        height: Math.max(110, Math.min(d.h + dy, 520)),
      });
    }
  };
  const endReplyDrag = () => {
    replyDragRef.current = null;
  };
  const resetReplyBox = () => setReplyBox(null);

  // --- UI settings (Settings tab) ---
  const [uiSettings, setUiSettings] = useState<UiSettings>(DEFAULT_UI_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  /** Which section of the settings panel was requested (null = default). */
  const [settingsSection, setSettingsSection] = useState<SectionId | null>(null);
  // Cap the number of tool-executing rounds to avoid runaway loops. Rounds
  // where the model only streams prose (no tool calls) don't count. When the
  // cap is reached mid-task, the run gets a fresh budget (checkpoint) up to
  // MAX_CHECKPOINTS times while it keeps making progress.
  const MAX_TOOL_ROUNDS = Math.max(10, Math.min(200, uiSettings.agentMaxToolRounds ?? 75));
  const [, setRecentFiles] = useState<string[]>([]);
  const [recentFolders, setRecentFolders] = useState<string[]>([]);

  const spec: ProviderSpec = getProviderSpec(settings);

  // --- Context-window usage -------------------------------------------------
  // `ctxReported` is the exact prompt-token count the provider gave us for the
  // last completed round — the real size of the context that was sent (system
  // prompt + full history + tool schemas). Because the conversation lives in
  // `messages`, this number follows it when you switch AI models mid-chat; each
  // new turn just refreshes the reading. Until the first reading lands we fall
  // back to a char/4 estimate (shown with a leading `~`).
  // Real context window when the provider reports one (Ollama /api/show,
  // OpenRouter /models, …), cached; the heuristic is only a labelled
  // fallback. The quick (sync) value renders immediately; the fetched value
  // replaces it once resolved, keyed so a model switch never shows a stale
  // limit from the previous model.
  //cant promise exact ctx window sizes
  //its an estimation folks!!!
  const limitKey = `${settings.provider}|${settings.baseUrl}|${settings.model}|${settings.localContextTokens ?? ""}|${settings.apiKey ? "k" : ""}`;
  const limitSettings = useMemo(
    () => settings,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [limitKey],
  );
  const quickLimit = useMemo(() => quickContextLimit(limitSettings), [limitSettings]);
  const [resolvedLimit, setResolvedLimit] = useState<{ key: string; info: ContextLimitInfo } | null>(null);
  useEffect(() => {
    let cancelled = false;
    void resolveContextLimit(limitSettings).then((info) => {
      if (!cancelled) setResolvedLimit({ key: limitKey, info });
    });
    return () => {
      cancelled = true;
    };
  }, [limitSettings, limitKey]);
  const ctxLimitInfo = resolvedLimit && resolvedLimit.key === limitKey ? resolvedLimit.info : quickLimit;
  const ctxLimit = ctxLimitInfo.limit;
  const estTokens = (() => {
    let chars = settings.systemPrompt.length + 800; // headroom for agent prompt
    for (const m of messages) chars += m.content.length;
    return Math.ceil(chars / 4);
  })();
  const ctxIsReal = ctxReported > 0;
  const ctxTokens = ctxIsReal ? ctxReported : estTokens;
  const ctxPct = Math.min(100, Math.round((ctxTokens / ctxLimit) * 100));

  // Breakdown for the context visualizer: system prompt vs. conversation.
  // When the provider reported exact prompt tokens we scale the char-based
  // split so both segments add up to the real number.
  const ctxSystemEst = Math.ceil((settings.systemPrompt.length + 800) / 4);
  const ctxSplitScale = ctxIsReal && estTokens > 0 ? ctxTokens / estTokens : 1;
  const ctxSystemTokens = Math.min(
    ctxTokens,
    Math.round(ctxSystemEst * ctxSplitScale),
  );
  const ctxHistoryTokens = Math.max(0, ctxTokens - ctxSystemTokens);
  const ctxInputPrice = estimateInputPricePerMillion(settings.model);
  const ctxSegments: TokenSegment[] = [
    {
      id: "system",
      label: "System prompt",
      tokens: ctxSystemTokens,
      costPerMillion: ctxInputPrice,
      colorClass: "bg-violet-500",
    },
    {
      id: "history",
      label: "Chat history",
      tokens: ctxHistoryTokens,
      costPerMillion: ctxInputPrice,
      colorClass: "bg-emerald-500",
    },
  ];

  // -PromptBar model menu: switch providers straight from the composer ---
  /** Rows for the PromptBar model menu — the active model first, then every
   *  other provider's default model. Picking one switches provider + model
   *  (this used to live in a pill in the top menu). */
  const promptModels = useMemo(() => {
    const activeModel =
      settings.provider === "freellmapi" ? spec.defaultModel : settings.model;
    const rows: { key: string; name: string; tag?: string }[] = [
      {
        key: `${settings.provider}:${activeModel}`,
        name: activeModel || spec.label,
        tag: spec.label,
      },
    ];
    for (const option of PROVIDER_OPTIONS) {
      if (option.id === settings.provider) continue;
      const provider = providerById(option.id);
      rows.push({
        key: `${option.id}:${provider.defaultModel}`,
        name: provider.defaultModel || provider.label,
        tag: provider.label,
      });
    }
    return rows;
  }, [settings.provider, settings.model, spec.label, spec.defaultModel]);

  /** Switch provider/model from the PromptBar. Mirrors the Settings panel:
   *  adopt the new provider's default endpoint, then persist to disk and to the
   *  active session so its tab remembers the model. */
  const handlePromptModelChange = (key: string) => {
    const parsed = parseProviderKey(key);
    if (!parsed || parsed.provider === settings.provider) return;
    const next = providerById(parsed.provider);
    const updated: AISettings = {
      ...settings,
      provider: parsed.provider,
      baseUrl: next.defaultBaseUrl,
      model:
        parsed.provider === "freellmapi"
          ? next.defaultModel
          : parsed.model || next.defaultModel,
    };
    setSettings(updated);
    void saveSettings(updated);
    if (activeSessionId) {
      setSessions((prev) =>
        prev.map((s) => (s.id === activeSessionId ? { ...s, settings: updated } : s))
      );
    }
  };

  /** Global shortcut body. Declared as an effect event so it always sees the
   *  latest refs/state while the listener itself is registered only once. */
  const onGlobalKey = useEffectEvent((e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
      e.preventDefault();
      setInfoPanelOpen(false);
      setPrivacyPolicyOpen(false);
      setSettingsSection("ai");
      setSettingsOpen(true);
    }
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "h") {
      e.preventDefault();
      setHistorySidebarOpen((v) => !v);
    }
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "p") {
      e.preventDefault();
      setCommandPaletteOpen((v) => !v);
    }
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "o") {
      e.preventDefault();
      openWorkspaceRef.current();
    }

    if ((e.ctrlKey || e.metaKey) && e.key === "`") {
      e.preventDefault();
      // setOpenTerminal((v) => !v);
    }
    if ((e.ctrlKey || e.metaKey) && e.key === ",") {
      e.preventDefault();
      setInfoPanelOpen(false);
      setPrivacyPolicyOpen(false);
      setSettingsSection(null);
      setSettingsOpen(true);
    }
    // Ctrl+Tab / Ctrl+Shift+Tab: cycle through open editor tabs.
    if (e.ctrlKey && e.key === "Tab") {
      e.preventDefault();
      const tabs = editorTabsRef.current;
      if (tabs.length > 1) {
        const idx = tabs.findIndex((t) => t.path === activeEditorRef.current);
        const next = e.shiftKey
          ? tabs[(idx - 1 + tabs.length) % tabs.length]
          : tabs[(idx + 1) % tabs.length];
        if (next) setActiveEditorPath(next.path);
      }
    }
  });

  useEffect(() => {
    mountedRef.current = true;
    window.addEventListener("keydown", onGlobalKey);
    return () => window.removeEventListener("keydown", onGlobalKey);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [s, sess, activeId, ui] = await Promise.all([
        loadSettings(),
        loadSessions(),
        loadActiveSessionId(),
        loadUiSettings(),
      ]);
      if (cancelled) return;

      setSettings(s);
      setUiSettings(ui);
      setActiveLanguage(ui.language);
      setRecentFiles(getRecentFiles());
      setRecentFolders(getRecentFolders());

      // If we have saved sessions, restore the active one (or the most recent).
      if (sess.length > 0) {
        setSessions(sess);
        const target = activeId
          ? sess.find((x) => x.id === activeId)
          : undefined;
        const session = target ?? sess[0];
        if (session) {
          setActiveSessionId(session.id);
            if (session.messagesLoaded === false) {
              setMessages([]);
              setActivities([]);
              void loadSessionById(session.id).then((full) => {
                if (!full) {
                  setMessages([]);
                  setActivities([]);
                  return;
                }
              setSessions((prev) =>
                prev.map((entry) => (entry.id === session.id ? { ...full, messagesLoaded: true } : entry)),
              );
              setMessages(sanitizeHistory(full.messages));
              setActivities(restoreSessionActivities(full.activities, full.messages));
            }).catch(() => {
              setMessages([]);
              setActivities([]);
            });
          } else {
            setMessages(sanitizeHistory(session.messages));
            setActivities(restoreSessionActivities(session.activities, session.messages));
          }
        }
      }

      setRestored(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Repair a stale local model name against what Ollama actually serves.
  // Example: a saved `my-model:latest` when the pulled model is namespaced
  // `author/my-model:latest` → Ollama answers 404 "model not found".
  const repairLocalModelName = useEffectEvent(async () => {
    const models = await listLocalModels();
    const resolved = resolveOllamaModelName(settings.model, models);
    if (!resolved || resolved === settings.model) return;
    const next = { ...settings, model: resolved };
    setSettings(next);
    void saveSettings(next);
  });
  useEffect(() => {
    if (!restored || settings.provider !== "ollama" || !settings.model) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reconcile the saved model name with the Ollama server
    void repairLocalModelName();
  }, [restored, settings.provider, settings.model]);

  // Browser build only. In the desktop app the deep-link hook owns OAuth
  // callbacks (tokens arrive via `agenticcoder://`, never in the webview URL),
  // so this is a fast no-op there; see useDeepLinkAuth() below.
  useEffect(() => {
    if (isNativeRuntime()) return;
    if (!isSupabaseConfigured) return;
    void handleOAuthRedirect();
  }, []);

  // VS Code style sign-in: `agenticcoder://auth/callback` lands here, the
  // session is restored, onAuthChanged fires and bootstrapCloud refreshes.
  useDeepLinkAuth();

  // ── Cloud bootstrap ───────────────────────────────────────────────────────
  // Runs once after local restore: if the user is signed in, pull their cloud
  // chats/settings and merge them over the local snapshot (newer updatedAt wins
  // per chat). If the cloud is empty (first sign-in) this device's data seeds
  // the account instead.
  const bootstrapCloud = async () => {
    if (!isSupabaseConfigured) {
      setAccountLoading(false);
      return;
    }
    setAccountLoading(true);
    // Never hang on "Checking your session…": any single Supabase step that
    // stalls (dead webview TLS, paused project, missing table) previously
    // left the Account tab on the loading placeholder forever with no error.
    // (Promise.race helper is inlined with a generic; `<T,>` keeps the .tsx
    // parser happy.)
    const withTimeout = <T,>(p: Promise<T>, ms: number, label: string): Promise<T> => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(label + " timed out after " + ms / 1000 + "s")), ms);
      });
      return Promise.race([p, timeout]).finally(() => {
        if (timer) clearTimeout(timer);
      });
    };
    try {
      const user = (await withTimeout(getCurrentUser(), 20000, "Session check")) as Awaited<
        ReturnType<typeof getCurrentUser>
      >;
      setAccount(user);
      if (!user) {
        setAccountProfile(null);
        byok.clearMemoryKeys();
        return;
      }
      const profile = (await withTimeout(getProfile(), 20000, "Profile load")) as Awaited<
        ReturnType<typeof getProfile>
      >;
      setAccountProfile(profile);
      try {
        await withTimeout(bootstrapAccountPlugins(user.id), 25000, "Plugin sync");
      } catch (pluginError) {
        // A missing/new plugin-data deployment must not prevent core account
        // sync (chats, profile, settings) from loading.
        console.warn("[auth] Plugin sync failed:", pluginError instanceof Error ? pluginError.message : pluginError);
      }
      const snapshot = (await withTimeout(cloudSync.loadAll(), 25000, "Cloud sync")) as Awaited<
        ReturnType<typeof cloudSync.loadAll>
      >;
      if (snapshot.settings) {
        // Cloud rows NEVER carry the API key — fetchSettings() returns
        // apiKey: "" on purpose (BYOK keys are account-only). Preserve the live
        // in-memory key here, otherwise a token-refresh sign-in silently blanks
        // the provider credential and kills an in-flight streaming turn before
        // the agent reaches its tool loop (which reads as "key unbound" +
        // "tools unavailable").
        //
        // Merge like the chats above — newer updatedAt wins — instead of
        // blindly adopting the cloud row. A stale row (an upsert that failed,
        // an edit made while signed out, an app closed inside the 250ms save
        // debounce) used to overwrite local settings on EVERY launch and auth
        // event, which is why the model id kept reverting while the
        // account-fetched BYOK key always survived. A device with no saved row
        // still seeds from the cloud; a legacy local row with no stamp beats
        // any cloud row rather than risk another silent revert.
        const cloud = snapshot.settings!;
        const hasLocal = await hasSavedSettings();
        setSettings((prev) => {
          if (!cloud.model) return prev; // never adopt an empty model
          if (!hasLocal) return { ...cloud, apiKey: prev.apiKey }; // fresh device
          const cloudAt = Date.parse(cloud.updatedAt ?? "");
          const localAt = Date.parse(prev.updatedAt ?? "");
          const cloudNewer =
            Number.isFinite(cloudAt) && Number.isFinite(localAt) && cloudAt > localAt;
          return cloudNewer ? { ...cloud, apiKey: prev.apiKey } : prev;
        });
      }
      if (snapshot.chats.length > 0) {
        setSessions((prev) => {
          const map = new Map(prev.map((s) => [s.id, s]));
          for (const c of snapshot.chats) {
            const local = map.get(c.id);
            // Never let an empty cloud row replace or erase a real local
            // history (including an unloaded local placeholder).
            if (c.messages.length === 0) continue;
            if (!local || local.messages.length === 0 || c.updatedAt > local.updatedAt) {
              // Activity feeds are device-local (the cloud chat schema only
              // stores messages/settings), so a newer cloud row must not
              // erase the feed already attached to this local session.
              map.set(c.id, { ...c, messagesLoaded: true, activities: local?.activities ?? [] });
            }
            // Remember cloud timestamps so the save-effect doesn't re-upload them.
            cloudPushedAtRef.current.set(c.id, Math.max(c.updatedAt, local?.updatedAt ?? 0));
          }
          return [...map.values()].sort((a, b) => b.updatedAt - a.updatedAt);
        });
      } else {
        // First sign-in on a fresh account: seed the cloud from this device.
        const [localSessions, localSettings] = await Promise.all([loadSessions(), loadSettings()]);
        if (localSessions.length > 0) {
          void cloudSync.upsertChats(localSessions);
          for (const s of localSessions) cloudPushedAtRef.current.set(s.id, s.updatedAt);
        }
        void cloudSync.upsertSettings(localSettings);
      }
    } catch (e) {
      // A stall/timeout here used to leave the Account tab on "Checking your
      // session…" forever (finally still clears the flag, but nobody saw WHY).
      console.warn("[auth] Cloud bootstrap failed:", e instanceof Error ? e.message : e);
    } finally {
      setAccountLoading(false);
    }
  };

  useEffect(() => {
    if (!restored) return;
    // Defer the initial bootstrap off the effect body (no setState-in-effect).
    const boot = window.setTimeout(() => void bootstrapCloud(), 0);
    // Live subscription: refresh account state on sign-in/out from any window.
    const off = onAuthChanged((user) => {
      setAccount(user);
      if (!user) {
        setAccountProfile(null);
        byok.clearMemoryKeys();
      } else {
        void bootstrapCloud();
      }
    });
    const unlistenAuthBroadcast = listen(AUTH_CHANGED_EVENT, () => {
      void bootstrapCloud();
    });
    return () => {
      window.clearTimeout(boot);
      off();
      void unlistenAuthBroadcast.then((unlisten) => unlisten());
    };
  }, [restored]);

  /** Re-read account + profile (called after Account-tab edits). */
  const refreshAccount = async () => {
    if (!isSupabaseConfigured) return;
    setAccountLoading(true);
    try {
      const user = await getCurrentUser();
      setAccount(user);
      setAccountProfile(user ? await getProfile() : null);
      if (!user) byok.clearMemoryKeys();
    } finally {
      setAccountLoading(false);
    }
  };

  // ── BYOK key injection ─────────────────────────────────────────────────────
  // The API key is never persisted with settings — it is resolved at runtime
  // from the encrypted account store. Keys belong to the account, so there is
  // no signed-out fallback and an unknown profile resolves to "no key".
  //
  // Imperative note: the dependency must be `accountProfile` (not
  // `accountProfile?.byokEnabled`) because `accountProfile` starts as `null`.
  // If we keyed off `accountProfile?.byokEnabled`, the value would be
  // `undefined` while the profile was null and ALSO when it landed on a row
  // where `byok_enabled` was `false` — both are falsy `undefined`-compatible
  // values, so the effect would skip re-running and the saved API key would
  // never be injected for that provider.
  useEffect(() => {
    if (!restored) return;
    if (!signedIn || !accountProfile) return;
    if (!accountProfile.byokEnabled) return;

    let cancelled = false;
    void byok
      .resolveApiKey(settings.provider, signedIn, accountProfile.byokEnabled)
      .then((key) => {
        if (cancelled) return;
        setSettings((prev) => ({ ...prev, apiKey: key }));
      })
      .catch((e) => {
        console.error("Failed to resolve API key:", e);
      });
    return () => {
      cancelled = true;
    };
  }, [settings.provider, signedIn, accountProfile, restored]);

  useEffect(() => {
    if (!restored) return;
    const t = setTimeout(() => {
      saveSettings(settings);
      // Mirror AI settings to the account (API key excluded — BYOK is separate).
      if (signedIn) void cloudSync.upsertSettings(settings);
    }, 250);
    return () => clearTimeout(t);
  }, [settings, restored, signedIn]);

  // Persist sessions whenever they change.
  useEffect(() => {
    if (!restored) return;
    const t = setTimeout(() => {
      saveSessions(sessions);
      // Push only chats that changed since the last cloud push.
      if (signedIn) {
        const changed = sessions.filter(
          (s) =>
            s.messagesLoaded !== false &&
            s.messages.length > 0 &&
            (cloudPushedAtRef.current.get(s.id) ?? 0) < s.updatedAt
        );
        if (changed.length > 0) {
          for (const s of changed) cloudPushedAtRef.current.set(s.id, s.updatedAt);
          void cloudSync.upsertChats(changed);
        }
      }
    }, 250);
    return () => clearTimeout(t);
  }, [sessions, restored, signedIn]);

  // Persist active session id.
  useEffect(() => {
    if (!restored) return;
    const t = setTimeout(() => {
      saveActiveSessionId(activeSessionId);
    }, 250);
    return () => clearTimeout(t);
  }, [activeSessionId, restored]);

  // Apply UI settings to the document immediately, then persist (debounced).
  useEffect(() => {
    let timer: number;
    const applyAndSchedule = () => {
      applyUiSettings(uiSettings);
      const nextDay = new Date();
      nextDay.setHours(24, 0, 0, 0);
      timer = window.setTimeout(
        applyAndSchedule,
        Math.max(1000, nextDay.getTime() - Date.now()),
      );
    };
    applyAndSchedule();
    return () => window.clearTimeout(timer);
  }, [uiSettings]);
  useEffect(() => {
    if (!restored) return;
    const t = setTimeout(() => {
      void saveUiSettings({ ...uiSettings, language: getActiveLanguage() });
    }, 250);
    return () => clearTimeout(t);
  }, [uiSettings, restored]);

  // Startup update check, once the saved preferences have loaded and only
  // when automatic update checks are enabled (Settings → About → Updates).
  useEffect(() => {
    if (!restored || !uiSettings.autoUpdateCheck) return;
    void Promise.resolve().then(() => runUpdateCheck(false));
  }, [restored, uiSettings.autoUpdateCheck, runUpdateCheck]);

  // Keep the composer's output-token budget in sync with the default effort
  // preference even before the user touches the effort menu.
  useEffect(() => {
    effortTokensRef.current = outputTokensForEffort(uiSettings.defaultEffort);
  }, [uiSettings.defaultEffort]);

  /** Merge a patch into UI settings (Settings tab writes here). */
  const updateUiSettings = (patch: Partial<UiSettings>) => {
    if (patch.language !== undefined && Object.keys(patch).length === 1) {
      setActiveLanguage(patch.language);
      void saveUiSettings({ ...uiSettings, language: patch.language });
      return;
    }
    setUiSettings((prev) => ({ ...prev, ...patch, language: getActiveLanguage() }));
  };

  /** Persist a batch of paths. An effect event so the debounce effect below can
   *  stay keyed on the tab list and delay settings only, instead of restarting
   *  on every render because `saveEditorFile` is re-created each time. */
  const saveDirtyTabs = useEffectEvent((paths: string[]) => {
    // eslint-disable-next-line react-hooks/immutability -- saveEditorFile is a hoisted declaration and this runs after render
    for (const p of paths) void saveEditorFile(p);
  });

  // Auto-save: debounce-save every dirty editor tab after the configured delay.
  useEffect(() => {
    if (!uiSettings.autoSave) return;
    const dirty = editorTabs.filter((t) => t.dirty);
    if (dirty.length === 0) return;
    const id = window.setTimeout(() => {
      saveDirtyTabs(dirty.map((t) => t.path));
    }, uiSettings.autoSaveDelayMs);
    return () => window.clearTimeout(id);
  }, [editorTabs, uiSettings.autoSave, uiSettings.autoSaveDelayMs]);

  // Keep the active session's messages in sync with the sessions list.
  // Commit tool activity immediately so switching chats cannot lose its feed.
  useLayoutEffect(() => {
    if (!restored || !activeSessionId) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- mirror the active chat into the sessions list
    setSessions((prev) => {
      const existing = prev.find((s) => s.id === activeSessionId);
      if (!existing) return prev;
      return prev.map((s) => s.id === activeSessionId
        ? { ...s, activities, updatedAt: Date.now() }
        : s);
    });
  }, [activities, activeSessionId, restored]);

  useEffect(() => {
    if (!restored || !activeSessionId) return;
    const t = setTimeout(() => {
      setSessions((prev) => {
        const existing = prev.find((s) => s.id === activeSessionId);
        if (!existing) return prev;
        const updated: ChatSession = {
          ...existing,
          messages,
          activities,
          updatedAt: Date.now(),
          title: existing.title !== "Untitled chat" ? existing.title : deriveTitle(messages),
          settings: existing.settings ?? settings,
          workspaceRoot: existing.workspaceRoot ?? workspaceRoot ?? undefined,
        };
        return prev.map((s) => (s.id === activeSessionId ? updated : s));
      });
    }, 250);
    return () => clearTimeout(t);
  }, [messages, activities, activeSessionId, restored, settings, workspaceRoot]);





  // Keep the chat pinned to the bottom while the user hasn't scrolled up.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (autoScrollRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, isLoading]);

  useEffect(() => {
    // Abort any in-flight stream when the component unmounts.
    return () => {
      streamControllerRef.current?.abort();
    };
  }, []);

  const handleSaveSettings = (next: AISettings) => {
    setSettings(next);
    void saveSettings(next);

    // Persist the settings into the active session so each chat tab
    // remembers which AI it was using.
    if (activeSessionId) {
      setSessions((prev) =>
        prev.map((s) => (s.id === activeSessionId ? { ...s, settings: next } : s))
      );
    }
  };

  /** Set when enabling a local model succeeds; the settings dialog closes and
   *  we hand keyboard focus back to the chat composer so typing just works. */
  const focusComposerAfterSettingsRef = useRef(false);
  useEffect(() => {
    if (settingsOpen || !focusComposerAfterSettingsRef.current) return;
    focusComposerAfterSettingsRef.current = false;
    const id = window.setTimeout(() => {
      document
        .querySelector<HTMLTextAreaElement>('textarea[aria-label="Prompt"]')
        ?.focus({ preventScroll: true });
    }, 0);
    return () => window.clearTimeout(id);
  }, [settingsOpen]);

  // Close the context visualizer popover with Escape.
  useEffect(() => {
    if (!ctxPanelOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCtxPanelOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ctxPanelOpen]);

  const handleSelectLocalModel = async (selection: LocalModelSelection): Promise<string | null> => {
    let provider: AISettings["provider"];
    let model: string;
    let baseUrl: string;
    try {
      if (selection.provider === "ollama") {
        const serverErr = await ensureOllamaReady();
        if (serverErr) return serverErr;
        provider = "ollama";
        model = selection.model;
        baseUrl = "http://127.0.0.1:11434";
      } else {
        await startLlamaCppServer(selection.modelId, {
          contextLength: settings.localContextTokens ?? 16384,
        });
        provider = "llamacpp";
        model = "local";
        baseUrl = "http://127.0.0.1:18080";
      }
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }

    const next: AISettings = {
      ...settings,
      provider,
      model,
      baseUrl,
      apiKey: "",
    };
    setSettings(next);
    void saveSettings(next);

    // Remember the local model choice for the active session too.
    if (activeSessionId) {
      setSessions((prev) =>
        prev.map((s) => (s.id === activeSessionId ? { ...s, settings: next } : s))
      );
    }

    // SettingsPanel closes itself after this resolves — focus the composer.
    focusComposerAfterSettingsRef.current = true;

    return null;
  };

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    // Consider "at bottom" when within 80px of the scroll bottom.
    autoScrollRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  /** Append to the trailing assistant placeholder's content (used while streaming). */
  const setLastAssistantContent = (content: string) => {
    if (!mountedRef.current) return;
    setMessages((prev) => {
      if (prev.length === 0 || prev[prev.length - 1].role !== "assistant") {
        // No assistant bubble present — add one (e.g. non-stream fallback).
        return [
          ...prev,
          {
            role: "assistant",
            content,
            provider: settings.provider,
            model: settings.model,
          },
        ];
      }
      const copy = [...prev];
      copy[copy.length - 1] = { ...copy[copy.length - 1], content };
      return copy;
    });
  };

  /** Append a finished tool round's narration to the trailing assistant's reasoning. */
  const appendLastAssistantReasoning = (text: string) => {
    if (!mountedRef.current) return;
    setMessages((prev) => {
      const last = prev[prev.length - 1];
      if (!last || last.role !== "assistant") return prev;
      const reasoning = last.reasoning ? `${last.reasoning}\n\n${text}` : text;
      const copy = [...prev];
      copy[copy.length - 1] = { ...last, reasoning };
      return copy;
    });
  };

  // Network providers can deliver dozens of tiny deltas per frame. Coalesce
  // those updates so markdown parsing and the rest of the chat shell do not
  // rerender for every token.
  //
  // The expensive part is `stripToolCalls`: it scans the *whole* accumulated
  // text for tool-call markup, so running it per delta makes a stream cost
  // O(n²) in the number of characters (a 32k-char answer took ~360ms of pure
  // CPU). Rendering is already throttled to one update per 50ms, so we do
  // the stripping there too — the visible result is identical, but the work is
  // now proportional to the number of *renders*, not the number of deltas.
  const scheduleStreamingAssistantContent = (raw: string) => {
    if (!mountedRef.current) return;
    const state = streamRenderRef.current;
    state.pending = raw;
    if (state.timer !== null) return;
    state.timer = window.setTimeout(() => {
      state.timer = null;
      const pending = state.pending;
      state.pending = "";
      if (!pending) return;
      const shown = stabilizeStreamingMarkdown(stripToolCalls(pending.slice(answerStartRef.current)));
      streamedContentRef.current = shown;
      setLastAssistantContent(shown);
    }, 30);
  };

  // Flush any pending render immediately. `runId` identifies the streaming run
  // that is flushing. A run that has been superseded (a newer run already
  // started) must not render its text into the newer run's bubble.
  const flushStreamingAssistantContent = (runId?: number) => {
    const state = streamRenderRef.current;
    if (runId !== undefined && runId !== streamRunRef.current) {
      // This run has been superseded — leave the newer run's state alone.
      return;
    }
    if (state.timer !== null) {
      window.clearTimeout(state.timer);
      state.timer = null;
    }
    if (state.pending) {
      const pending = state.pending;
      state.pending = "";
      const shown = stabilizeStreamingMarkdown(stripToolCalls(pending.slice(answerStartRef.current)));
      streamedContentRef.current = shown;
      setLastAssistantContent(shown);
    }
  };

  /** Remove any trailing empty assistant bubble (used for errors / aborts). */
  const removeEmptyAssistant = () => {
    if (!mountedRef.current) return;
    setMessages((prev) => {
      if (prev.length === 0 || prev[prev.length - 1].role !== "assistant") return prev;
      if (prev[prev.length - 1].content.trim().length > 0) return prev;
      return prev.slice(0, -1);
    });
  };

  // Invalidate the in-flight streaming run: it must not write anything into
  // the chat anymore (used when the chat is cleared or a session is switched).
  const invalidateStreamingRun = () => {
    streamRunRef.current++;
    if (streamRenderRef.current.timer !== null) {
      window.clearTimeout(streamRenderRef.current.timer);
      streamRenderRef.current.timer = null;
    }
    streamRenderRef.current.pending = "";
    streamRawRef.current = "";
    streamedContentRef.current = "";
    answerStartRef.current = 0;
  };

  const stopChat = () => {
    // Abort the in-flight request. The stream loop detects the abort and
    // finalizes whatever content we collected so far. The run is *not*
    // invalidated here — the partial output must still be committed.
    streamControllerRef.current?.abort();
    setIsLoading(false);
  };

  /**
   * Transcribe a recorded clip with the active provider's speech endpoint.
   * Falls back to the bundled FreeLLMAPI router when the active provider has
   * no `/audio/transcriptions` endpoint (Ollama, llama.cpp, Anthropic, …).
   */
  const transcribeRecording = async (audio: Blob): Promise<string> => {
    let key = settings.apiKey;
    if (!key.trim() && isSupabaseConfigured) {
      try {
        key =
          (await byok.resolveApiKey(
            settings.provider,
            true,
            accountProfile?.byokEnabled ?? true,
          )) || "";
      } catch {
        // Fall through: transcriptionTarget will simply have no auth header.
      }
    }

    let target = transcriptionTarget({ ...settings, apiKey: key });
    if (!target && window.neoDesktop) {
      try {
        await window.neoDesktop.invoke("freellmapi_start");
        const routerKey = await invoke<string | null>("freellmapi_unified_key");
        if (routerKey) {
          target = transcriptionTarget({
            ...settings,
            provider: "freellmapi",
            baseUrl: "http://127.0.0.1:3001/v1",
            apiKey: routerKey,
          });
        }
      } catch {
        // Router not available — the error below explains what is supported.
      }
    }
    if (!target) {
      throw new Error(
        "Dictation isn't available for this provider. Switch to OpenAI, Groq, Mistral, DeepInfra, Together, Fireworks, or SambaNova, or add a speech-capable key to the FreeLLMAPI router.",
      );
    }
    if (target.endpoint.startsWith("http://127.0.0.1:3001")) {
      await window.neoDesktop?.invoke("freellmapi_start");
    }

    if (!window.neoDesktop) {
      throw new Error("Dictation needs the Struct desktop app.");
    }
    // Send the WAV as base64: it is guaranteed to survive the IPC bridge on
    // every platform, while a typed array is not (older Electron builds).
    const bytes = new Uint8Array(await audio.arrayBuffer());
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    const audioBase64 = btoa(binary);
    try {
      const result = await invoke<{ text: string }>("transcribe_audio", {
        endpoint: target.endpoint,
        model: target.model,
        headers: target.headers,
        audio: audioBase64,
        mimeType: audio.type || "audio/wav",
        filename: "dictation.wav",
        language: speechLanguage(uiSettings.speechLanguage),
      });
      return result?.text ?? "";
    } catch (error) {
      const message = cleanNativeError(error);
      console.error("[dictation] transcription failed", {
        provider: settings.provider,
        model: target.model,
        endpoint: target.endpoint,
        message,
      });
      if (/not implemented:\s*transcribe_audio/i.test(message)) {
        throw new Error(
          "Restart Struct to finish enabling dictation — the desktop process changed.",
          { cause: error },
        );
      }
      if (/outside Electron/i.test(message)) {
        throw new Error("Dictation needs the Struct desktop app.", { cause: error });
      }
      if (/no_transcription_models/i.test(message)) {
        throw new Error(
          "No speech model is set up in the FreeLLMAPI router. Add an OpenAI or Groq key in its dashboard, or switch to a provider with speech-to-text.",
          { cause: error },
        );
      }
      if (/\((401|403)\)/.test(message)) {
        throw new Error(
          `The speech service rejected the request (${settings.provider}). Check the provider's API key in Settings.`,
          { cause: error },
        );
      }
      if (/\(404\)/.test(message)) {
        throw new Error(
          `This provider has no /audio/transcriptions endpoint (${settings.provider}). Switch to OpenAI, Groq, or Mistral.`,
          { cause: error },
        );
      }
      throw new Error(message || `Dictation failed (${settings.provider}).`, { cause: error });
    }
  };

  const newChat = () => {
    streamControllerRef.current?.abort();
    // The run must not write into the cleared chat.
    invalidateStreamingRun();
    // Resolve any in-flight approval so the tool loop unwinds instead of
    // hanging on a promise that will never be settled.
    approvalRef.current?.resolve(false);
    approvalRef.current = null;
    setPendingApproval(null);
    questionRef.current?.resolve(null);
    questionRef.current = null;
    setPendingQuestion(null);
    // The activity feed is per-conversation, not global — clear it with the
    // messages or the previous run's tool rows linger in the new chat.
    setActivities([]);
    setMessages([]);
    setQueuedMessages([]);
    setCtxReported(0);
    setError(null);
    setActiveSessionId(null);
    setIsLoading(false);
  };

  const selectSession = (id: string) => {
    setMainView("chat");
    streamControllerRef.current?.abort();
    // The run must not write into the session we are switching to.
    invalidateStreamingRun();
    approvalRef.current?.resolve(false);
    approvalRef.current = null;
    setPendingApproval(null);
    questionRef.current?.resolve(null);
    questionRef.current = null;
    setPendingQuestion(null);
    setQueuedMessages([]);
    const session = sessions.find((s) => s.id === id);
    if (!session) return;
    activeSessionIdRef.current = id;
    setActiveSessionId(id);
    if (session.messagesLoaded === false) {
      setMessages([]);
      setActivities([]);
      void (async () => {
        try {
          let full = await loadSessionById(id);
          if ((!full || full.messages.length === 0) && signedIn) {
            const cloudChats = await cloudSync.fetchChats();
            full = cloudChats?.find((chat) => chat.id === id) ?? full;
          }
          if (activeSessionIdRef.current !== id) {
            return;
          }
          if (full) {
            setSessions((prev) =>
              prev.map((entry) => (entry.id === id ? { ...full, messagesLoaded: true } : entry)),
            );
            if (full.messages.length === 0) {
              setMessages([]);
              setActivities([]);
            } else {
              setMessages(sanitizeHistory(full.messages));
              setActivities(restoreSessionActivities(full.activities, full.messages));
            }
          } else {
            setError("This chat could not be loaded from this device or your account.");
            setMessages([]);
            setActivities([]);
          }
        } catch (error) {
          if (activeSessionIdRef.current === id) {
            setError(error instanceof Error ? error.message : "This chat could not be loaded.");
            setMessages([]);
            setActivities([]);
          }
        }
      })();
    } else {
      setMessages(sanitizeHistory(session.messages));
      setActivities(restoreSessionActivities(session.activities, session.messages));
    }
    setCtxReported(0);
    // Restore the AI provider/model this tab was using (fall back to global).
    if (session.settings) {
      setSettings(session.settings);
    }
    setError(null);
    setIsLoading(false);
  };

  const deleteSession = (id: string) => {
    setSessions((prev) => prev.filter((s) => s.id !== id));
    // Remove it from the account too.
    if (signedIn) void cloudSync.deleteChat(id);
    if (activeSessionId === id) {
      setActiveSessionId(null);
      setActivities([]);
      setPendingApproval(null);
      questionRef.current?.resolve(null);
      questionRef.current = null;
      setPendingQuestion(null);
      setMessages([]);
      setCtxReported(0);
    }
  };

  useEffect(() => {
    const syncRoot = () => {
      const root = localStorage.getItem(SHARED_WS_KEY);
      if (root) setWorkspaceRoot((prev) => (prev === root ? prev : root));
    };
    syncRoot();
    window.addEventListener("focus", syncRoot);
    window.addEventListener("storage", syncRoot);
    return () => {
      window.removeEventListener("focus", syncRoot);
      window.removeEventListener("storage", syncRoot);
    };
  }, []);

  /** Max simultaneously open editor tabs (LRU-evicted beyond this). */
  const MAX_OPEN_TABS = 10;

  const openFileInEditor = async (path: string) => {
    setActiveEditorPath(path);
    if (editorTabs.some((t) => t.path === path)) return;
    try {
      const content = await invoke<string>("fs_read_file", { path });
      setRecentFiles(pushRecentFile(path));
      setEditorTabs((prev) => {
        if (prev.some((t) => t.path === path)) return prev;
        let next: EditorTab[] = [...prev, { path, content, dirty: false }];
        // LRU cap: evict oldest clean tabs so the pane never fills with
        // every file ever opened.
        while (next.length > MAX_OPEN_TABS) {
          const evictIdx = next.findIndex((t) => !t.dirty && t.path !== path);
          if (evictIdx === -1) break;
          next = next.filter((_, i) => i !== evictIdx);
        }
        return next;
      });
    } catch (e) {
      setError(t("app.failedToOpen", { path, error: e instanceof Error ? e.message : String(e) }));
    }
  };


  /** Open a workspace folder — the agent reads/writes inside it. */
  const openWorkspaceFolder = async () => {
    const picked = await openDialog({ title: t("app.openFolder"), directory: true });
    if (!picked.length) return; // user cancelled
    const root = picked[0];
    localStorage.setItem(SHARED_WS_KEY, root);
    setWorkspaceRoot(root);
    setRecentFolders(pushRecentFolder(root));
  };

  const selectWorkspaceFolder = (root: string) => {
    localStorage.setItem(SHARED_WS_KEY, root);
    setWorkspaceRoot(root);
    setRecentFolders(pushRecentFolder(root));
  };

  // Late-bound so the Ctrl+Shift+E shortcut registered above always calls the
  // current closure.
  useLayoutEffect(() => {
    openWorkspaceRef.current = () => void openWorkspaceFolder();
  });

  /** Persist the active tab back to disk via the Tauri fs command. */
  // Declared as a hoisted function so effects above (auto-save, shortcuts)
  // can reference it without a use-before-declaration violation.
  async function saveEditorFile(path: string) {
    const tab = editorTabs.find((t) => t.path === path);
    if (!tab) return;
    try {
      await invoke("fs_write_file", { path, content: tab.content });
      setEditorTabs((prev) =>
        prev.map((t) => (t.path === path ? { ...t, dirty: false } : t))
      );
    } catch (e) {
      setError(t("app.failedToSave", { path, error: e instanceof Error ? e.message : String(e) }));
    }
  }

  // Mirror of editorTabs for use inside intervals / async callbacks.
  const editorTabsRef = useRef<EditorTab[]>([]);
  useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/immutability -- ref mirror for async callbacks
    editorTabsRef.current = editorTabs;
  });

  // Ref mirror of the focused tab path for the async agent loop. Set via an
  // effect so we never write refs during render.
  const activeEditorRef = useRef<string | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/immutability -- ref mirror for async callbacks
    activeEditorRef.current = activeEditorPath;
  }, [activeEditorPath]);

  const syncTabWithDisk = async (path: string) => {
    let disk: string | null = null;
    try {
      disk = await invoke<string>("fs_read_file", { path });
    } catch {
      disk = null; // file was deleted / moved / is unreadable
    }
    setEditorTabs((prev) => {
      const idx = prev.findIndex((t) => t.path === path);
      if (idx === -1) return prev;
      const tab = prev[idx];
      if (disk === null) return tab.dirty ? prev : prev.filter((t) => t.path !== path);
      if (tab.dirty || tab.content === disk) return prev;
      const next = [...prev];
      next[idx] = { ...tab, content: disk };
      return next;
    });
  };

  /** Refresh every open tab from disk. */
  const syncAllOpenTabs = () => {
    for (const t of editorTabsRef.current) void syncTabWithDisk(t.path);
  };
  // Ref indirection so intervals and the tool loop always call the latest closure.
  const syncAllOpenTabsRef = useRef<() => void>(() => {});
  useLayoutEffect(() => {
    syncAllOpenTabsRef.current = syncAllOpenTabs;
  });

  /** Open the live desktop mirror in its own window (browser tab in the web preview). */
  const openDesktopWindow = async () => {
    try {
      if (window.neoDesktop) await invoke("open_desktop_window");
      else window.open(`${window.location.pathname}?window=desktop`, "_blank", "noopener,noreferrer");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  /** Approve a pending destructive tool call. `scope` = "session" remembers
   *  the grant for this tool until the app closes. */
  const handleApproveTool = (id: string, scope: "once" | "session" = "once") => {
    const pending = approvalRef.current;
    if (!pending || pending.id !== id) return;
    if (scope === "session") sessionApprovedToolsRef.current.add(pending.tool);
    setPendingApproval(null);
    approvalRef.current = null;
    pending.resolve(true);
  };

  /** Deny a pending destructive tool call. */
  const handleDenyTool = (id: string) => {
    const pending = approvalRef.current;
    if (!pending || pending.id !== id) return;
    setPendingApproval(null);
    approvalRef.current = null;
    pending.resolve(false);
  };

  /** Ask the user to approve a destructive tool call. */
  const requestApproval = (id: string, tool: string): Promise<boolean> =>
    new Promise<boolean>((resolve) => {
      approvalRef.current?.resolve(false); // resolve any stale dialog
      approvalRef.current = { id, tool, resolve };
    });

  /** Resolve the pending ask_user question (`null` = skipped/aborted). */
  const answerQuestion = useCallback((answer: QnaAnswer | null) => {
    const pending = questionRef.current;
    if (!pending) return;
    questionRef.current = null;
    setPendingQuestion(null);
    pending.resolve(answer);
  }, []);

  /** Show a question from the agent and wait for the user's answer. */
  const askUser = useCallback(
    (question: QnaQuestion) =>
      new Promise<QnaAnswer | null>((resolve) => {
        questionRef.current?.resolve(null); // resolve any stale question
        questionRef.current = { id: question.id, resolve };
        setPendingQuestion(question);
      }),
    [],
  );

  const streamRound = async (
    history: Message[],
    agentic: boolean,
    signal: AbortSignal,
    promptSuffix = "",
        mcpTools?: Map<string, McpToolEntry>,
    modelOverride?: { provider: ProviderId; model: string },
    runId?: number,
    apiKeyOverride?: string,
  ): Promise<StreamRoundResult> => {
    const identityProvider = modelOverride?.provider ?? settings.provider;
    const identityModel = modelOverride?.model ?? settings.model;
    const runtimeIdentity = `\n\nRuntime identity: you are the model "${identityModel || "unknown"}" served by the provider "${identityProvider}" inside Struct. If asked which model or provider you are, answer with exactly these values; never claim to be a different model.`;
    const effectiveSettings: AISettings = {      ...settings,
      ...(apiKeyOverride !== undefined ? { apiKey: apiKeyOverride } : {}),
      ...(modelOverride
        ? { provider: modelOverride.provider, model: modelOverride.model }
        : {}),
      ...(agentic
        ? {
            systemPrompt: `${settings.systemPrompt}${runtimeIdentity}

${AGENTIC_PROMPT}${settings.toolAllowance === "read-only" ? `

Tool allowance: Read Only. Only inspect or search; do not attempt to modify files, run commands, or use MCP tools not explicitly declared read-only.` : ""}${promptSuffix ? `

${promptSuffix}` : ""}`,
          }
        : settings.toolAllowance === "none"
          ? {
              systemPrompt: `${settings.systemPrompt}${runtimeIdentity}

Tool allowance: No Tools Allowed. Do not attempt to use tools or claim to have used them. Answer only from the conversation and supplied context.`,
            }
          : {}),
    };
    const s = getProviderSpec(effectiveSettings);
    if (s.id === "freellmapi" && window.neoDesktop) {
      try {
        await window.neoDesktop.invoke("freellmapi_start");
      } catch (error) {
        throw new Error(
          `Could not start the bundled FreeLLMAPI router: ${
            error instanceof Error ? error.message : String(error)
          }`,
          { cause: error }
        );
      }
    }
    const endpoint = s.buildUrl(effectiveSettings);
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...buildAuthHeaders(s, effectiveSettings.apiKey),
    };

    const additionalTools = mcpTools
      ? [...mcpTools.entries()].map(([name, tool]) => ({
          name,
          description: tool.description ?? `MCP tool ${tool.tool}`,
          parameters:
            tool.schema && typeof tool.schema === "object"
              ? tool.schema
              : { type: "object", properties: {}, required: [] },
        }))
      : undefined;
    // Screenshots are large. Keep only the newest one in the request context;
    // older screenshots stay in the transcript for the activity UI but would
    // multiply token cost if every round replayed them.
    let keepImageIndex = -1;
    for (let i = history.length - 1; i >= 0; i--) {
      if (history[i].images?.length) {
        keepImageIndex = i;
        break;
      }
    }
    // A model that already rejected an image this session gets no screenshots;
    // the saved file path in the tool output is still useful to it.
    const historyForModel = visionUnsupported(effectiveSettings)
      ? historyWithoutImages(history)
      : keepImageIndex === -1
        ? history
        : history.map((m, i) =>
            m.images?.length && i !== keepImageIndex
              ? { ...m, images: undefined }
              : m
          );
    const buildBody = (h: Message[]) =>
      s.buildBody(effectiveSettings, h, {
        enableTools: agentic,
        additionalTools,
        maxOutputTokens: effortTokensRef.current,
      });
    let body = buildBody(historyForModel);

    // Token budget guard — pause the run before spending when a configured
    // limit (Settings → Dashboard) would be exceeded by this request.
    const limitErr = checkRateLimit(estimateTokens(JSON.stringify(body)));
    if (limitErr) throw new Error(limitErr);

    // Use the signal from sendMessage so cancellation is handled by a single
    // source of truth (no separate per-round AbortController).
    let res: Response;
    try {
      res = await platformFetch(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal,
      });
    } catch (netErr) {
      if (signal.aborted) {
        throw new Error("__ABORTED__", { cause: netErr });
      }
      throw new Error(
        `Could not connect to ${endpoint}: ${
          netErr instanceof Error ? netErr.message : String(netErr)
        }`,
        { cause: netErr }
      );
    }

    if (signal.aborted) throw new Error("__ABORTED__");

    // Text-only models often answer a screenshot with a 400. Retry once with
    // the images stripped instead of failing the whole turn; the tool output
    // still names the saved file so the model can keep working. Remember the
    // model so later rounds skip screenshots entirely.
    if (!res.ok && keepImageIndex !== -1) {
      const imageError = await res.clone().text().catch(() => "");
      if (looksLikeImageError(res.status, imageError)) {
        markNoVision(effectiveSettings);
        try {
          body = buildBody(historyWithoutImages(historyForModel));
          res = await platformFetch(endpoint, {
            method: "POST",
            headers,
            body: JSON.stringify(body),
            signal,
          });
        } catch {
          /* fall through to the normal error below */
        }
      }
    }

    if (!res.ok) {
      let detail: string = `HTTP ${res.status} ${res.statusText}`;
      try {
        const text = await res.text();
        if (text) {
          const trimmed = text.trim();
          // If the server returned HTML (e.g. a website instead of an API),
          // don't dump the whole page — show a concise message instead.
          if (trimmed.startsWith("<") || trimmed.toLowerCase().includes("<!doctype")) {
            detail = `The server returned an HTML page (not an API response). Check that the base URL points to a valid AI API endpoint, not a website.`;
          } else {
            try {
              const parsed = JSON.parse(trimmed) as JsonDict;
              const errMsg = parsed?.error as JsonDict | undefined;
              detail =
                (errMsg?.message as string) ||
                (parsed?.message as string) ||
                trimmed;
            } catch {
              detail = trimmed.length > 500 ? trimmed.slice(0, 500) + "…" : trimmed;
            }
          }
        }
      } catch {
        /* keep the status-based detail */
      }
      let msg = `API error (${res.status}): ${detail}`;
      if (res.status === 401 || res.status === 403) {
        msg += ` ${s.authErrorHint(res.status, settings)}`;
      }
      if (res.status === 404 && settings.provider === "ollama") {
        const names = (await listLocalModels()).map((m) => m.name);
        if (names.length > 0) {
          msg += ` Ollama has: ${names.join(", ")}. Pick one in the model menu.`;
        }
      }
      if ((res.status === 404 || res.status === 410) && settings.provider === "nvidia") {
        msg += ` NVIDIA NIM rejected the model "${settings.model}" (retired or unavailable). Pick a current model at build.nvidia.com; the base URL should be https://integrate.api.nvidia.com/v1.`;
      }

      // Self-healing retries for two recoverable 400s:
      //  1. Google thinking models — a missing thought_signature means replayed
      //     functionCall parts lack the opaque signature the model originally
      //     returned (turns saved before signature capture existed). The
      //     signature is unrecoverable, so retry with tool-call turns
      //     downgraded to plain text.
      //  2. Local models that reject native tools outright (Ollama: "<model>
      //     does not support tools"). Remember the model for this session —
      //     buildBody omits `tools` for it from now on — and retry without
      //     native tools; the agent loop still runs on the text-based tool
      //     protocol (parseToolCalls below).
      const sigHeal = res.status === 400 && /thought[_ ]?signature/i.test(detail);
      const noToolsHeal = res.status === 400 && /does not support tools/i.test(detail);
      if (sigHeal || noToolsHeal) {
        if (noToolsHeal) markNoNativeTools(effectiveSettings);
        const retryBody = s.buildBody(effectiveSettings, history, {
          enableTools: noToolsHeal ? false : agentic,
          additionalTools,
          maxOutputTokens: effortTokensRef.current,
          ...(sigHeal ? { forceTextTools: true } : {}),
        });
        const retryRes = await platformFetch(endpoint, {
          method: "POST",
          headers,
          body: JSON.stringify(retryBody),
          signal,
        });
        if (!retryRes.ok) {
          let retryDetail: string = `HTTP ${retryRes.status} ${retryRes.statusText}`;
          try {
            const text = await retryRes.text();
            if (text.trim() && !text.trim().startsWith("<")) {
              try {
                const parsed = JSON.parse(text.trim()) as JsonDict;
                const errMsg = parsed?.error as JsonDict | undefined;
                retryDetail = (errMsg?.message as string) || text.trim().slice(0, 500);
              } catch {
                retryDetail = text.trim().slice(0, 500);
              }
            }
          } catch {
            /* keep status-based detail */
          }
          throw new Error(`API error (${retryRes.status}): ${retryDetail}`);
        }
        if (signal.aborted) throw new Error("__ABORTED__");
        res = retryRes;
      } else {
        throw new Error(msg);
      }
    }

    const bodyStream = res.body;
    let usageIn = 0;
    let usageOut = 0;
    let sawUsage = false;
    if (!bodyStream) {
      const data = (await res.json().catch(() => null)) as JsonDict | null;
      const acc0: NativeToolAcc[] = [];
      if (data) {
        ingestNativeChunk(data, acc0);
        const u = s.extractUsage?.(data);
        if (u && (u.input != null || u.output != null)) {
          usageIn = u.input ?? 0;
          usageOut = u.output ?? 0;
          sawUsage = true;
        }
        const text = s.extractContent(data);
        // No stream to read: the whole response arrives at once. Render it
        // through the same raw -> visible pipeline so it is not lost.
        if (text && runId === streamRunRef.current) {
          scheduleStreamingAssistantContent(streamRawRef.current + text);
        }
        void recordUsage(
          settings.provider,
          settings.model,
          sawUsage && usageIn > 0 ? usageIn : estimateTokens(JSON.stringify(body)),
          sawUsage && usageOut > 0 ? usageOut : estimateTokens(text)
        );
        return {
          text,
          nativeCalls: nativeAccToCalls(acc0),
          usageIn: sawUsage && usageIn > 0 ? usageIn : 0,
        };
      }
      return { text: "", nativeCalls: [] };
    }

    const reader = bodyStream.getReader();
    const decoder = new TextDecoder("utf-8");
    let buffer = "";
    let round = "";
    // Raw text of the previous rounds. The visible text is derived from it by
    // stripToolCalls, which now runs once per rendered frame rather than once
    // per delta — so we must keep the *raw* text here, not the stripped one.
    const base = streamRawRef.current;
    const nativeAcc: NativeToolAcc[] = [];

    try {
      while (!signal.aborted) {
        let step: { done: boolean; value?: Uint8Array };
        try {
          step = await reader.read();
        } catch (e) {
          if (signal.aborted) break;
          throw e;
        }
        if (step.done) break;

        buffer += decoder.decode(step.value, { stream: true });
        const lines = buffer.split(NL);
        buffer = lines.pop() ?? "";

        for (const raw of lines) {
          let line = raw.trim();
          if (!line) continue;
          if (line.startsWith("data:")) line = line.slice(5).trim();
          if (!line) continue;
          if (line === "[DONE]") continue;
          if (line.startsWith(":")) continue;
          try {
            const json = JSON.parse(line) as Record<string, unknown>;
            // Accumulate native function-calling chunks so tool-only rounds
            // are not lost when no text deltas are emitted.
            ingestNativeChunk(json, nativeAcc);
            const u = s.extractUsage?.(json);
            if (u && (u.input != null || u.output != null)) {
              // Counters are cumulative (Anthropic `message_start`/`message_delta`,
              // Google's per-chunk `usageMetadata`, OpenAI's final `include_usage`
              // chunk), so keep the latest reading instead of summing — summing
              // would multiply the total by every chunk that carried it.
              if (u.input != null) usageIn = u.input;
              if (u.output != null) usageOut = u.output;
              sawUsage = true;
            }
            const delta = s.extractDelta(json);
            if (delta) {
              round += delta;
              // Hand the *raw* text to the renderer; it strips tool markup
              // once per throttled frame instead of once per delta.
              if (runId === streamRunRef.current) {
                scheduleStreamingAssistantContent(base + round);
              }
            }
          } catch {
            continue;
          }
        }
      }
      buffer += decoder.decode();
      // Some providers close the response without a trailing newline.
      if (buffer.trim() && !signal.aborted) {
        let line = buffer.trim();
        if (line.startsWith("data:")) line = line.slice(5).trim();
        if (line && line !== "[DONE]") {
          try {
            const json = JSON.parse(line) as Record<string, unknown>;
            ingestNativeChunk(json, nativeAcc);
            const delta = s.extractDelta(json);
            if (delta) {
              round += delta;
              // Hand the *raw* text to the renderer; it strips tool markup
              // once per throttled frame instead of once per delta.
              if (runId === streamRunRef.current) {
                scheduleStreamingAssistantContent(base + round);
              }
            }
          } catch {
            // Ignore an incomplete non-JSON trailer.
          }
        }
      }
    } finally {
      reader.releaseLock();
    }

    if (!round && nativeAcc.length === 0 && !signal.aborted) {
      try {
        const nonStreamBody = {
          ...(s.buildBody(effectiveSettings, history, {
            enableTools: agentic,
            additionalTools,
            maxOutputTokens: effortTokensRef.current,
          }) as Record<string, unknown>),
          stream: false,
        } as Record<string, unknown>;
        // Google uses a different URL for streaming vs. non-streaming.
        const nonStreamUrl = endpoint.includes("streamGenerateContent")
          ? endpoint.replace("streamGenerateContent", "generateContent")
          : endpoint;
        const fallbackRes = await platformFetch(nonStreamUrl, {
          method: "POST",
          headers,
          body: JSON.stringify(nonStreamBody),
          signal,
        });
        if (fallbackRes.ok) {
          const data = (await fallbackRes.json().catch(() => null)) as JsonDict | null;
          if (data) {
            round = s.extractContent(data);
            ingestNativeChunk(data, nativeAcc);
            const u = s.extractUsage?.(data);
            if (u && (u.input != null || u.output != null)) {
              usageIn = u.input ?? 0;
              usageOut = u.output ?? 0;
              sawUsage = true;
            }
            // The non-streaming response never went through a delta, so render
            // it here. It goes through the same raw -> visible pipeline, which
            // strips tool markup and stabilizes the markdown.
            if (round && runId === streamRunRef.current) {
              scheduleStreamingAssistantContent(base + round);
            }
          }
        }
      } catch {
        /* stream error — keep whatever we have (may be empty) */
      }
    }

    if (!signal.aborted) {
      void recordUsage(
        settings.provider,
        settings.model,
        sawUsage && usageIn > 0 ? usageIn : estimateTokens(JSON.stringify(body)),
        sawUsage && usageOut > 0 ? usageOut : estimateTokens(round)
      );
    }
    return {
      text: round,
      nativeCalls: nativeAccToCalls(nativeAcc),
      usageIn: sawUsage && usageIn > 0 ? usageIn : 0,
    };
  };

  /** Speak an assistant reply (markdown stripped) and resolve when done. */
  const speakVoiceReply = (text: string) =>
    new Promise<void>((resolve) => {
      const clean = text
        .replace(/```[\s\S]*?```/g, " Code block. ")
        .replace(/\[(.*?)\]\(.*?\)/g, "$1")
        .replace(/[*#_`>]/g, "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 1600);
      if (!clean || !("speechSynthesis" in window)) {
        resolve();
        return;
      }
      const utterance = new SpeechSynthesisUtterance(clean);
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve();
      };
      // Windows can silently drop speak() after cancel(): never hang the loop.
      const timer = window.setTimeout(finish, Math.min(120_000, 5_000 + clean.length * 60));
      utterance.onend = finish;
      utterance.onerror = finish;
      window.speechSynthesis.cancel();
      window.setTimeout(() => window.speechSynthesis.speak(utterance), 0);
    });

  /** Transcribe one recorded segment, send it, speak the answer, listen again. */
  const handleVoiceSegment = async (mimeType: string) => {
    if (voiceBusyRef.current) return;
    voiceBusyRef.current = true;
    try {
      const blob = new Blob(voiceChunksRef.current, { type: mimeType || "audio/webm" });
      voiceChunksRef.current = [];
      if (blob.size < 1200) return;
      const text = (await transcribeRecording(blob)).trim();
      if (!text || !voiceModeRef.current) return;
      await sendMessage(text);
      // Let React flush the reply before reading it back.
      await new Promise((resolve) => setTimeout(resolve, 0));
      const lastReply = [...messagesRef.current].reverse().find((entry) => entry.role === "assistant");
      if (lastReply?.content && voiceModeRef.current) {
        await speakVoiceReply(lastReply.content);
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      voiceBusyRef.current = false;
      if (voiceModeRef.current) void startVoiceSegment();
    }
  };

  /** Record until the user stops speaking (or 15s), then hand it off. */
  const startVoiceSegment = async () => {
    if (!voiceModeRef.current || voiceBusyRef.current) return;
    const stream = voiceStreamRef.current;
    if (!stream) return;
    if (typeof MediaRecorder === "undefined") {
      setError("Recording isn't supported in this build.");
      return;
    }
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream);
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
      return;
    }
    voiceChunksRef.current = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) voiceChunksRef.current.push(event.data);
    };
    recorder.onstop = () => {
      void handleVoiceSegment(recorder.mimeType);
    };
    voiceRecorderRef.current = recorder;
    recorder.start();

    let audioContext: AudioContext;
    try {
      audioContext = new AudioContext();
    } catch (error) {
      try { recorder.stop(); } catch { /* already stopped */ }
      setError(
        `Audio input unavailable: ${error instanceof Error ? error.message : String(error)}`,
      );
      return;
    }
    const source = audioContext.createMediaStreamSource(stream);
    const analyser = audioContext.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    const data = new Uint8Array(analyser.fftSize);
    // eslint-disable-next-line react-hooks/purity -- monotonic clock for silence detection, not render output
    const startedAt = performance.now();
    let spoke = false;
    let silenceSince = 0;
    const tick = () => {
      if (!voiceModeRef.current || voiceRecorderRef.current !== recorder) {
        void audioContext.close();
        return;
      }
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (const value of data) {
        const normalized = (value - 128) / 128;
        sum += normalized * normalized;
      }
      const rms = Math.sqrt(sum / data.length);
      const now = performance.now();
      if (rms > 0.035) {
        spoke = true;
        silenceSince = 0;
      } else if (spoke) {
        if (!silenceSince) silenceSince = now;
        if (now - silenceSince > 1100) {
          try { recorder.stop(); } catch { /* already stopped */ }
          void audioContext.close();
          return;
        }
      }
      // Nothing said for 4s: stop without sending the silence.
      if (!spoke && now - startedAt > 4000) {
        try { recorder.stop(); } catch { /* already stopped */ }
        void audioContext.close();
        return;
      }
      if (now - startedAt > 15000) {
        try { recorder.stop(); } catch { /* already stopped */ }
        void audioContext.close();
        return;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };

  const toggleVoiceMode = async () => {
    if (voiceModeRef.current) {
      voiceModeRef.current = false;
      setVoiceMode(false);
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
      try { voiceRecorderRef.current?.stop(); } catch { /* already stopped */ }
      voiceRecorderRef.current = null;
      voiceStreamRef.current?.getTracks().forEach((track) => track.stop());
      voiceStreamRef.current = null;
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      voiceStreamRef.current = stream;
      voiceModeRef.current = true;
      setVoiceMode(true);
      await startVoiceSegment();
    } catch (error) {
      // Release the mic and leave voice mode off when startup fails.
      voiceModeRef.current = false;
      setVoiceMode(false);
      try { voiceRecorderRef.current?.stop(); } catch { /* already stopped */ }
      voiceRecorderRef.current = null;
      voiceStreamRef.current?.getTracks().forEach((track) => track.stop());
      voiceStreamRef.current = null;
      setError(
        `Microphone unavailable: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  };

  const sendMessage = async (
    overrideText?: string,
    hiddenContext = "",
    attachments: MessageAttachment[] = [],
  ) => {
    const trimmed = (overrideText ?? message).trim();
    if (!trimmed && attachments.length === 0) return;
    if (isLoading) {
      // The agent is mid-run: queue instead of interrupting it.
      queuedIdRef.current += 1;
      setQueuedMessages((prev) => [
        ...prev,
        {
          id: `q${queuedIdRef.current}`,
          text: trimmed,
          context: hiddenContext || undefined,
          attachments: attachments.length ? attachments : undefined,
        },
      ]);
      setMessage("");
      return;
    }

    // --- Fail-fast validation BEFORE touching the in-flight stream. ---
    const s = getProviderSpec(settings);
    let apiKeyForRun = settings.apiKey;
    if (s.needsAuth) {
      // On cold launch, account bootstrap and the BYOK-fetch effect can still
      // be in flight when the user sends their first message. Resolve the key
      // here as well so the first request uses it immediately.
      if (!apiKeyForRun.trim() && isSupabaseConfigured) {
        try {
          let user = account;
          let profile = accountProfile;
          if (!user && accountLoading) {
            user = await getCurrentUser();
            if (user) profile = await getProfile();
          }
          if (user) {
            apiKeyForRun = await byok.resolveApiKey(
              settings.provider,
              true,
              profile?.byokEnabled ?? true
            );
            if (apiKeyForRun) {
              setAccount(user);
              if (profile) setAccountProfile(profile);
              setSettings((prev) => ({ ...prev, apiKey: apiKeyForRun }));
            }
          }
        } catch (e) {
          console.warn("[auth] Could not resolve provider key before send:", e);
        }
      }
      const trimmedKey = apiKeyForRun.trim();
      if (!trimmedKey) {
        setError(
          signedIn
            ? t("app.noApiKey", { provider: s.label })
            : t("app.signInForApiKey", { provider: s.label })
        );
        return;
      }
      const authErr = s.validateAuth(trimmedKey);
      if (authErr) {
        setError(authErr);
        return;
      }
    }

    const base = settings.baseUrl.trim().replace(/\/+$/, "");
    if (!base) {
      setError(t("app.baseUrlEmpty"));
      return;
    }

    // The activity feed is per-run and is intentionally NOT cleared on send —
    // tool usage rows should stay visible until the user dismisses each row.
    streamControllerRef.current?.abort();
    streamControllerRef.current = null;

    setError(null);
    setMessage("");

    // If there's no active session, create one for this new conversation.
    // Snapshot the current AI settings so this tab remembers its model.
    if (!activeSessionId) {
      const newId = generateSessionId();
      const now = Date.now();
      const newSession: ChatSession = {
        id: newId,
        title: t("app.untitledChat"),
        messages: [],
        activities: [],
        createdAt: now,
        updatedAt: now,
        settings,
        ...(workspaceRoot ? { workspaceRoot } : {}),
      };
      setSessions((prev) => [newSession, ...prev]);
      setActiveSessionId(newId);
    }

    // Optimistically render the user message and a streaming assistant bubble.
    setMessages((prev) => [
      ...prev,
      {
        role: "user",
        content: trimmed,
        // Kept out of the bubble, replayed to the provider on later turns.
        context: hiddenContext || undefined,
        // Rendered as file/folder chips instead of inlined text.
        attachments: attachments.length ? attachments : undefined,
      },
    ]);
    setMessages((prev) => [
      ...prev,
      {
        role: "assistant",
        content: "",
        // Snapshot the agent at send time so this reply keeps its own logo
        // even if the user switches provider/model before or after it.
        provider: settings.provider,
        model: settings.model,
      },
    ]);

    // Provider conversation for this agentic run. Attachment contents ride
    // along as hidden context: the provider sees them, but the user bubble
    // keeps only the prompt (+ a compact 📎 marker) instead of a wall of text.
    const modelInput = hiddenContext ? `${trimmed}\n\n${hiddenContext}` : trimmed;
    const historyWithContext = sanitizeHistory(messages).map((m) =>
      m.context ? { ...m, content: `${m.content}\n\n${m.context}` } : m,
    );
    const agentHistory: Message[] = [
      ...historyWithContext,
      { role: "user", content: modelInput },
    ];

    const toolAllowance = settings.toolAllowance ?? "all";
    const agentic = shouldUseAgenticMode(trimmed) && toolAllowance !== "none";
    const activeEditorAtSend = activeEditorRef.current;

    // Build the agent's environment suffix: a high-level project map,
    // open tabs, and any MCP tools exposed by enabled servers.
    let promptSuffix = "";
    const mcpDiscovery = agentic
      ? Promise.all(
          loadMcpServers()
            .filter((s) => s.enabled)
            .map(async (s) => {
              try {
                return { server: s, tools: await listMcpTools(s), error: null };
              } catch (error) {
                return {
                  server: s,
                  tools: [],
                  error: error instanceof Error ? error.message : String(error),
                };
              }
            })
        )
      : Promise.resolve([]);
    if (agentic && workspaceRoot) {
      try {
        const projectMap = await getProjectContext(workspaceRoot);
        promptSuffix += `${projectMap}\n\n`;
      } catch {
        /* fallback to simple listing if indexing fails */
        try {
          const entries = await invoke<FsEntry[]>("fs_list_dir", { path: workspaceRoot });
          const names = entries.map((e) => (e.is_dir ? `${e.name}/` : e.name));
          promptSuffix += `Workspace root: ${workspaceRoot}\nEntries: ${names.slice(0, 25).join(", ")}\n`;
        } catch {
          /* no listing available — continue without it */
        }
      }
    }

    let userFileNote = "";
    if (agentic) {
      const rel = (p: string): string =>
        workspaceRoot && p.startsWith(workspaceRoot)
          ? p.slice(workspaceRoot.length).replace(/^[\\/]+/, "")
          : p;
      const openTabs = editorTabsRef.current;
      if (openTabs.length > 0) {
        promptSuffix += `\n\nOpen editor tabs: ${openTabs.map((t) => rel(t.path)).join(", ")}`;
        const activeTab = openTabs.find((t) => t.path === activeEditorAtSend) ?? null;
        if (activeTab) {
          const dirOf = (p: string): string => {
            const i = Math.max(p.lastIndexOf("\\"), p.lastIndexOf("/"));
            return i > 0 ? p.slice(0, i) : p;
          };
          promptSuffix += `\nThe ACTIVE file the user is viewing: ${rel(activeTab.path)} (folder: ${dirOf(activeTab.path)}). Treat references to "this file" or "the current file" as this one. All relative paths resolve against this folder. Work ONLY on this file — do NOT browse, describe, or summarize other files/folders unless explicitly asked.`;
          const MAX_INLINE = 8000;
          const bodyText =
            activeTab.content.length <= MAX_INLINE
              ? activeTab.content
              : `${activeTab.content.slice(0, MAX_INLINE)}\n...[truncated - call read_active_file or read_file for more]`;
          promptSuffix += `\n\nCurrent contents of ${rel(activeTab.path)}:\n${bodyText}\n(end of ${rel(activeTab.path)})`;
          userFileNote = `(Working file: ${rel(activeTab.path)} — its complete source is already in your system context above. Start analyzing it immediately; do not ask for it.)`;
        }
      } else if (workspaceRoot) {
        promptSuffix += `\n\nNo files are currently open in the editor. If the task is ambiguous, use list_dir or search_files to locate the right file before reading.`;
      } else if (homeRoot) {
        promptSuffix += `\n\nNo project folder is open — your default working directory is ${homeRoot}. Relative paths (like ".") resolve there; use absolute paths for anything outside it. You may list, read and search any folder the user asks about.`;
      }

      // Pinned files (from the Context menu) are injected verbatim so the
      // agent always has them available without needing to read them.
      if (pinnedPaths.length > 0) {
        const MAX_PINNED = 8000;
        for (const p of pinnedPaths) {
          const tab = editorTabsRef.current.find((t) => t.path === p);
          let content: string | null = tab ? tab.content : null;
          if (content == null) {
            try {
              content = await invoke<string>("fs_read_file", { path: p });
            } catch {
              content = null; // unreadable (deleted, binary, folder…) — skip
            }
          }
          if (content == null) continue;
          const capped =
            content.length <= MAX_PINNED
              ? content
              : `${content.slice(0, MAX_PINNED)}\n...[truncated — call read_file for more]`;
          promptSuffix += `\n\nPINNED FILE ${rel(p)}:\n${capped}\n(end of pinned ${rel(p)})`;
        }
        promptSuffix += `\n\nThe PINNED FILE sections above were explicitly attached by the user — treat them as primary context.`;
      }
    }

    // The annotated user message is what small models actually attend to.
    if (userFileNote) {
      const lastMsg = agentHistory[agentHistory.length - 1];
      if (lastMsg && lastMsg.role === "user") {
        lastMsg.content = `${lastMsg.content}\n\n${userFileNote}`;
      }
    }

    const mcpTools = new Map<string, McpToolEntry>();
    if (agentic) {
      const discoveries = await mcpDiscovery;
      for (const { server, tools, error } of discoveries) {
        for (const t of tools) {
          mcpTools.set(`mcp_${server.name}_${t.name}`, {
            server,
            tool: t.name,
            description: t.description,
            schema: t.inputSchema,
            readOnly: t.readOnly,
          });
        }
        if (error) {
          promptSuffix += `\nMCP server "${server.name}" is unavailable: ${error}. Do not claim its tools are available; continue with built-in tools or explain the connection error.`;
        }
      }
      if (mcpTools.size > 0) {
        promptSuffix += `

MCP tools available (call via {"name": "<full name>", "arguments": {...}}). Parameters marked (required) MUST be included in arguments or the call fails:
${[...mcpTools.entries()]
  .map(([k, m]) => {
    const sig = formatMcpToolSchema(m.schema);
    return sig ? `- ${k}\n  ${sig}` : `- ${k}`;
  })
  .join(NL)}

MCP call rules:
- If a call fails naming a missing argument (e.g. "datamodel_type is required", "studio_id is required"), re-call WITH that argument included.
- Tools needing id-style arguments (e.g. studio_id) get them from a discovery tool on the same server (e.g. list_roblox_studios) — call that first, then pass the id on every later call to that server.
- Batch independent calls together in one round (e.g. discovery + reads) to save round trips.`;
      }
    }

    setIsLoading(true);
    // Any run that is still unwinding must no longer touch the chat bubble.
    // This also drops any text/timer left pending by a previous run, so a
    // stale timer cannot fire into this run's bubble.
    invalidateStreamingRun();
    const runId = streamRunRef.current;

    const abortCtrl = new AbortController();
    streamControllerRef.current = abortCtrl;

    try {
      let ranTools = 0;
      let toolRounds = 0;
      let sawRawOutput = false;
      // Anti-haywire state: prose-nudges issued, and consecutive rounds whose
      // calls all failed with identical signatures.
      let nudgeCount = 0;
      let failStreak = 0;
      let lastFailSig = "";
      let lastToolCallSig = "";
      // Cumulative failures per tool NAME (across rounds). Catches models
      // that keep failing with *different* arguments (e.g. guessing news
      // site URLs one after another), which the identical-signature guard
      // below can never trip. A success resets the count, and hitting the
      // limit only BENCHES that tool — the rest of the turn continues.
      const toolFailCounts = new Map<string, number>();
      const TOOL_FAIL_LIMIT = 8;
      // If the model keeps calling benched tools despite the instruction to
      // stop, end the turn after this many extra attempts.
      const BANNED_TOOL_CALL_LIMIT = 3;
      const bannedTools = new Set<string>();
      let bannedToolCalls = 0;
      let totalFails = 0;
      let totalSuccesses = 0;
      // Budget checkpoints: each checkpoint refills the round budget so long
      // tasks never dead-end mid-run while they keep making progress.
      let checkpointsUsed = 0;
      let lastCheckpointSuccesses = 0;
      let totalRounds = 0;
      // Per-turn cache of read-only tool results. Weak models frequently
      // re-emit identical read calls in later rounds; serving them from cache
      // skips redundant filesystem work. Cleared whenever a mutating tool runs.
      const readOnlyCache = new Map<string, { ok: boolean; output: string; data?: unknown }>();

      while (!abortCtrl.signal.aborted) {
        // Keep the provider conversation inside the model's context window:
        // the oldest middle turns are dropped with an explicit marker.
        // Trim what gets resent every round (old tool output + screenshots).
        const conserved = conserveAgentHistory(agentHistory);
        if (conserved !== agentHistory) agentHistory.splice(0, agentHistory.length, ...conserved);
        const compaction = compactHistory(agentHistory, quickContextLimit(settings).limit);
        if (compaction.compacted) {
          agentHistory.splice(0, agentHistory.length, ...compaction.history);
        }
        answerStartRef.current = streamRawRef.current.length;
        const round = await streamRound(
          agentHistory,
          agentic,
          abortCtrl.signal,
          promptSuffix,
          mcpTools,
          undefined,
          runId,
          apiKeyForRun
        );
        // Keep the raw text of every round so the next round can append to it
        // (the visible text is derived from this, never the other way round).
        // This happens *before* the abort check so the text of an aborted
        // round is still preserved for the final commit.
        if (runId === streamRunRef.current) {
          streamRawRef.current += round.text;
        }
        if (abortCtrl.signal.aborted) break;
        // Adopt the provider's exact context size for the pill/readout. The
        // conversation itself lives in `messages`, so this value follows it
        // across model switches; each new round just refreshes the number.
        if (round.usageIn && round.usageIn > 0) setCtxReported(round.usageIn);
        const raw = round.text;
        if (raw.trim().length > 0 || round.nativeCalls.length > 0) sawRawOutput = true;

        agentHistory.push({
          role: "assistant",
          content: raw,
          ...(round.nativeCalls.length > 0
            ? {
                toolCalls: round.nativeCalls.map((c, i) => ({
                  id: c.id ?? `call_${toolRounds}_${i}`,
                  name: c.name,
                  arguments: c.arguments,
                  thoughtSignature: c.thoughtSignature,
                })),
              }
            : {}),
        });

        const calls: { call: ToolCall; native: boolean; key: string }[] = [];
        const seenKeys = new Set<string>();
        for (const { call, native } of [
          ...(agentic ? round.nativeCalls.map((c) => ({ call: c, native: true })) : []),
          ...(agentic ? parseToolCalls(raw).map((c) => ({ call: c, native: false })) : []),
        ]) {
          if (!isToolName(call.name) && !call.name.startsWith("mcp_")) continue;
          const key = `${call.name}:${JSON.stringify(call.arguments)}`;
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);
          calls.push({ call, native, key });
        }

        const toolCallSig = calls.map(({ key }) => key).sort().join("|");
        if (toolCallSig && toolCallSig === lastToolCallSig) {
          setError(
            "Stopped because the model repeated the same tool calls instead of using their results. Try again or switch models."
          );
          break;
        }
        lastToolCallSig = toolCallSig;

        // If the model produced no tool calls, we're done.
        if (calls.length === 0) {
          // Recovery: weak local models often DESCRIBE tool calls in prose
          // ("Sure! Let's use the web_search function...") or emit an EMPTY
          // code fence instead of actually emitting a call. Nudge them to
          // emit a real block instead of ending.
          if (
            agentic &&
            nudgeCount < 2 &&
            /(\b(function call|tool call|tool_call|read_file|list_dir|search_files|web_search|web_fetch)\b|web search|search the web|fetch (the |this |that )?url|```|<[a-z_]+\s*\/?>|\b\w+_\w+\(\)|\bcall\s+(read|list|get|search)_|(?:can'?t|cannot|unable to|don't have|do not have).{0,30}\b(access|use|call).{0,20}\btools?\b)/i.test(raw)
          ) {
            nudgeCount++;
            // Tailor the example to what the user actually asked for: a web
            // question gets a web_search example (with their own message as
            // the query so it can be copied verbatim), otherwise list_dir.
            const wantsWeb =
              /(search|news|latest|web\b|internet|fetch|url|https?|weather|docs|documentation)/i.test(trimmed) ||
              /(web_search|web search|search the web|fetch\b)/i.test(raw);
            const example = wantsWeb
              ? `{"name": "web_search", "arguments": {"query": ${JSON.stringify(trimmed.slice(0, 140))}}}`
              : `{"name": "list_dir", "arguments": {"path": "."}}`;
            agentHistory.push({
              role: "user",
              content:
                `You claimed or described tool access but did not actually emit a call. You have real tools. Reply with EXACTLY ONE real tool-call block as your entire message:\n<tool_call>\n${example}\n</tool_call>\nNo prose, no code fences, no capability disclaimers.`,
            });
            continue;
          }
          break;
        }

        // This round asked for tools, so its narration was reasoning, not the
        // answer: move it into the collapsible reasoning panel and clear the
        // answer area for the round that follows.
        if (calls.length > 0) {
          const reasoned = stripToolCalls(round.text).trim();
          if (reasoned) {
            appendLastAssistantReasoning(reasoned);
            answerStartRef.current = streamRawRef.current.length;
            flushStreamingAssistantContent(runId);
            setLastAssistantContent("");
          }
        }

        // Plain prose rounds (thinking out loud between calls) don't consume
        // the budget — only rounds that actually execute tools do.
        if (toolRounds >= MAX_TOOL_ROUNDS) {
          if (checkpointsUsed < MAX_CHECKPOINTS && totalSuccesses > lastCheckpointSuccesses) {
            // Still making progress — grant a fresh budget and keep working
            // instead of dead-ending mid-task.
            checkpointsUsed++;
            lastCheckpointSuccesses = totalSuccesses;
            toolRounds = 0;
            agentHistory.push({
              role: "user",
              content: `Checkpoint: you have used ${totalRounds} tool rounds. Your tool budget has been EXTENDED — keep working autonomously until the task is fully complete. Do not stop to summarize or ask for confirmation. If the task is already done, write the final summary now.`,
            });
            continue;
          }
          setError(t("app.toolTurnsExhausted"));
          break;
        }
        toolRounds++;
        totalRounds++;

        const activityIds = new Map<string, string>();
        const responseMessageIndex = messages.length + 1;
        const planned: AgenticActivityType[] = calls.map(({ call }) => {
          const id = activityId();
          activityIds.set(`${call.name}:${JSON.stringify(call.arguments)}`, id);
          return { id, tool: call.name, args: call.arguments, status: "pending", messageIndex: responseMessageIndex };
        });
        setActivities((prev) => [...prev, ...planned]);

        const patchActivity = (id: string, patch: Partial<AgenticActivityType>) =>
          setActivities((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a)));

        const resultsByKey = new Map<
          string,
          { ok: boolean; output: string; data?: unknown; images?: string[] }
        >();

        const toolPermissions = settings.toolPermissions ?? DEFAULT_TOOL_PERMISSIONS;
        const isAllowedByToolAllowance = (name: string): boolean => {
          if (toolAllowance === "none") return false;
          if (toolAllowance === "read-only") {
            // Sub-agents inherit Read Only, so delegating work to them is itself
            // non-mutating. They cannot write files or run commands either.
            if (name === "spawn_agents") return true;
            if (name.startsWith("mcp_")) return mcpTools.get(name)?.readOnly === true;
            return !isDestructive(name);
          }
          const category = toolCategory(name);
          if (category === "other") return true;
          return toolPermissions[category] !== false;
        };
        const allowedCalls = calls.filter(({ call, key }) => {
          if (isAllowedByToolAllowance(call.name)) return true;
          const output =
            toolAllowance === "none"
              ? "Tool use is disabled by the current tool allowance setting."
              : toolAllowance === "read-only"
                ? "This tool is blocked by the Read Only setting. Only non-mutating tools and MCP tools declared read-only are allowed."
                : `The "${toolCategory(call.name)}" tool category is disabled in Agent permissions.`;
          resultsByKey.set(key, { ok: false, output });
          const id = activityIds.get(key);
          if (id) patchActivity(id, { status: "denied", error: output });
          return false;
        });

        const effRoot =
          workspaceRoot ??
          (() => {
            const a = activeEditorRef.current;
            if (!a) return null;
            const i = Math.max(a.lastIndexOf("\\"), a.lastIndexOf("/"));
            return i > 0 ? a.slice(0, i) : null;
          })() ??
          homeRoot;

        const runToolCall = async (
          call: ToolCall
        ): Promise<{ ok: boolean; output: string; data?: unknown; images?: string[] }> => {
          // A tool benched for repeated failures is short-circuited: the
          // model is told to move on instead of hammering it.
          if (bannedTools.has(call.name)) {
            bannedToolCalls++;
            return {
              ok: false,
              output: `Tool "${call.name}" is disabled for the rest of this turn after repeated failures. Use a different tool, or answer from what you already have.`,
            };
          }
          // Weak local models frequently emit tool calls with EMPTY arguments
          // (e.g. web_search with no query). Rescue the common cases by
          // falling back to the user's own message, so one malformed call
          // doesn't send the model into a retry loop.
          const args = { ...call.arguments };
          if (call.name === "web_search" && !String(args.query ?? "").trim()) {
            args.query = trimmed;
          } else if (call.name === "search_files" && !String(args.pattern ?? "").trim()) {
            args.pattern = trimmed;
          }
          // MCP tools are dynamic ("mcp_<server>_<tool>") — route them to
          // their server instead of the built-in executor.
          if (call.name.startsWith("mcp_")) {
            const mcp = mcpTools.get(call.name);
            if (!mcp) {
              return {
                ok: false,
                output: `Unknown MCP tool "${call.name}". It may belong to a server that is offline or disabled. Available MCP tools: ${
                  [...mcpTools.keys()].join(", ") || "(none)"
                }.`,
              };
            }
            try {
              return await callMcpTool(mcp.server, mcp.tool, args);
            } catch (e) {
              return {
                ok: false,
                output: `MCP tool "${call.name}" failed: ${e instanceof Error ? e.message : String(e)}`,
              };
            }
          }
          // git_* and analyze_project_structure are workspace-scoped: with no
          // folder open, effRoot falls back to the home directory, where they
          // would only fail noisily ("not a git repository", "Unknown" type).
          // Keep them gated on an explicitly opened project folder instead.
          if (
            !workspaceRoot &&
            (call.name === "analyze_project_structure" || call.name.startsWith("git_"))
          ) {
            return {
              ok: false,
              output:
                "No project folder is open, so this tool is unavailable. Ask the user to open their project folder (sidebar → Open Folder); these tools operate on the open workspace, not the home directory.",
            };
          }
          const editor = {
            openPaths: editorTabsRef.current.map((t) => t.path),
            activePath: activeEditorRef.current,
            getTabContent: (p: string) =>
              editorTabsRef.current.find((t) => t.path === p)?.content ?? null,
            openBrowserPreview: async (url: string) => openBrowserPreview(url),
            askUser,
            aiEditImage: aiEditOpenMedia,
            generateMedia: generateOpenMedia,
          };
          // `spawn_agents` runs independent child agents. The spawn call itself
          // went through the normal approval flow (or auto-approve), so the
          // children inherit that grant for the duration of the swarm.
          const swarm = {
            run: (swarmArgs: Record<string, unknown>) => {
              setSwarmAgents([]);
              setSwarmSelected("");
              return runSwarm(swarmArgs, {
                settings: { ...settings, apiKey: apiKeyForRun },
                workspaceRoot: effRoot,
                editor: { ...editor, askUser: undefined },
                autoApprove: true,
                readOnly: toolAllowance === "read-only",
                permissions: toolPermissions,
                signal: abortCtrl.signal,
                maxOutputTokens: effortTokensRef.current,
                // `desktop:"virtual"` gives each child its own Xvfb screen and
                // pointer, so their mouse actions never collide with the user
                // or with each other.
                createDesktop: async () => {
                  const info = await invoke<{
                    id: string;
                    display?: string;
                    width: number;
                    height: number;
                  }>("virtual_start", { width: 1280, height: 800 });
                  const id = info.id || info.display || "";
                  return {
                    id,
                    invoke: <T,>(
                      command: string,
                      payload: Record<string, unknown> = {},
                    ) =>
                      invoke<T>(command.replace(/^computer_/, "virtual_"), {
                        ...payload,
                        id,
                      }),
                    dispose: async () => {
                      try {
                        await invoke("virtual_stop", { id });
                      } catch {
                        /* already gone */
                      }
                    },
                  };
                },
                onEvent: (event) => {
                  const id = `swarm-${event.index}`;
                  if (event.type === "agent_start") {
                    setSwarmAgents((prev) => [
                      ...prev.filter((agent) => agent.id !== id),
                      { id, name: event.role, task: event.task, status: "running", tools: 0 },
                    ]);
                    setSwarmSelected((prev) => prev || id);
                  } else if (event.type === "agent_desktop") {
                    setSwarmAgents((prev) =>
                      prev.map((agent) =>
                        agent.id === id ? { ...agent, desktop: event.desktop } : agent,
                      ),
                    );
                  } else if (event.type === "agent_tool") {
                    setSwarmAgents((prev) =>
                      prev.map((agent) =>
                        agent.id === id ? { ...agent, tools: agent.tools + 1 } : agent,
                      ),
                    );
                  } else if (event.type === "agent_done") {
                    setSwarmAgents((prev) =>
                      prev.map((agent) =>
                        agent.id === id
                          ? { ...agent, status: event.ok ? "done" : "failed" }
                          : agent,
                      ),
                    );
                  } else if (event.type === "agent_error") {
                    setSwarmAgents((prev) =>
                      prev.map((agent) =>
                        agent.id === id ? { ...agent, status: "failed" } : agent,
                      ),
                    );
                  }
                },
              });
            },
          };
          try {
            const result = await executeTool(call.name, args, effRoot, editor, swarm, undefined, { noVision: visionUnsupported(settings) });
            return {
              ok: result.ok,
              output: truncateToolOutput(result.output),
              data: result.data,
              images: result.images,
            };
          } catch (e) {
            return {
              ok: false,
              output: `Tool "${call.name}" crashed: ${e instanceof Error ? e.message : String(e)}`,
            };
          }
        };

        // --- Read-only batch (parallel). MCP tools the server declares
        // read-only (readOnlyHint) join this batch too — they run without
        // approval and get cached. Unknown MCP tools stay in the sequential
        // batch to be safe. ---
        const isMcpName = (n: string) => n.startsWith("mcp_");
        const readOnly = allowedCalls.filter(({ call }) => {
          if (isDestructive(call.name)) return false;
          // Desktop-control steps are ordered (move → click → screenshot),
          // so never run them in parallel with each other.
          if (call.name.startsWith("computer_")) return false;
          if (!isMcpName(call.name)) return true;
          return mcpTools.get(call.name)?.readOnly === true;
        });
        if (readOnly.length > 0) {
          readOnly.forEach(({ key }) => {
            if (readOnlyCache.has(key)) return; // cached — no spinner needed
            const id = activityIds.get(key);
            if (id) patchActivity(id, { status: "running" });
          });
          await Promise.all(
            readOnly.map(async ({ call, key }) => {
              const cached = readOnlyCache.get(key);
              const result = cached ?? (await runToolCall(call));
              if (!cached) readOnlyCache.set(key, result);
              resultsByKey.set(key, result);
              ranTools++;
              const id = activityIds.get(key);
              if (id) {
                patchActivity(
                  id,
                  result.ok
                    ? { status: "done", output: result.output, data: result.data }
                    : { status: "error", error: result.output }
                );
              }
            })
          );
        }

        // --- Desktop control (strict call order). Screenshots must see the
        // result of the move/click that preceded them, so computer_* tools run
        // one at a time in the order the model emitted them. Mutations ask for
        // approval; reads (info/screenshot/move) run straight through. ---
        const computerCalls = allowedCalls.filter(({ call }) =>
          call.name.startsWith("computer_")
        );
        for (const { call, key } of computerCalls) {
          const id = activityIds.get(key);
          if (!id) continue;
          let approved =
            !isDestructive(call.name) ||
            settings.autoApproveTools === true ||
            sessionApprovedToolsRef.current.has(call.name);
          if (!approved) {
            setPendingApproval({
              id,
              tool: call.name,
              args: call.arguments,
              status: "pending",
              messageIndex: responseMessageIndex,
            });
            approved = await requestApproval(id, call.name);
            setPendingApproval(null);
          }
          if (!approved) {
            patchActivity(id, { status: "denied" });
            resultsByKey.set(key, {
              ok: false,
              output:
                "User denied approval for this operation. Do not retry it; explain and propose alternatives.",
            });
            continue;
          }
          const startedAt = Date.now();
          patchActivity(id, { status: "running", startedAt });
          const result = await runToolCall(call);
          resultsByKey.set(key, result);
          if (result.ok) ranTools++;
          patchActivity(
            id,
            result.ok
              ? {
                  status: "done",
                  output: result.output.slice(0, 4000),
                  data: result.data,
                  durationMs: Date.now() - startedAt,
                }
              : {
                  status: "error",
                  error: result.output.slice(0, 2000),
                  durationMs: Date.now() - startedAt,
                }
          );
        }

        // --- Mutating batch (sequential, each behind user approval). ---
        const mutating = allowedCalls.filter(
          ({ call }) =>
            !call.name.startsWith("computer_") &&
            (isDestructive(call.name) ||
              (isMcpName(call.name) && mcpTools.get(call.name)?.readOnly !== true))
        );
        /** Tools whose result can be shown as a line diff in the activity feed. */
        const FILE_MUTATORS = new Set(["write_file", "append_file", "replace_in_file"]);
        for (const { call, key } of mutating) {
          const id = activityIds.get(key);
          if (!id) continue;

          // Snapshot the file before the change so we can render a diff.
          let beforeContent: string | null = null;
          let targetPath = "";
          if (
            FILE_MUTATORS.has(call.name) &&
            typeof call.arguments.path === "string"
          ) {
            targetPath = call.arguments.path;
            try {
              beforeContent = await invoke<string>("fs_read_file", {
                path: resolveFsPath(targetPath, effRoot),
              });
            } catch {
              beforeContent = null; // new file
            }
          }

          // A Read Only swarm can only do read-only work, so there is nothing
          // for the user to approve before spawning it.
          let approved =
            settings.autoApproveTools === true ||
            (toolAllowance === "read-only" && call.name === "spawn_agents") ||
            sessionApprovedToolsRef.current.has(call.name);
          if (!approved) {
            setPendingApproval({ id, tool: call.name, args: call.arguments, status: "pending", messageIndex: responseMessageIndex });
            approved = await requestApproval(id, call.name);
            setPendingApproval(null);
          }
          if (!approved) {
            patchActivity(id, { status: "denied" });
            resultsByKey.set(key, {
              ok: false,
              output:
                "User denied approval for this operation. Do not retry it; explain and propose alternatives.",
            });
            continue;
          }

          const startedAt = Date.now();
          patchActivity(id, { status: "running", startedAt });
          // A mutation invalidates every cached read-only result.
          readOnlyCache.clear();
          const result = await runToolCall(call);
          resultsByKey.set(key, result);
          if (result.ok) ranTools++;
          patchActivity(
            id,
            result.ok
              ? {
                  status: "done",
                  output: result.output.slice(0, 4000),
                  data: result.data,
                  durationMs: Date.now() - startedAt,
                }
              : {
                  status: "error",
                  error: result.output.slice(0, 2000),
                  durationMs: Date.now() - startedAt,
                }
          );
          // Reflect filesystem mutations in the editor immediately, show a
          // line-by-line diff in the activity feed, and open the changed file.
          if (result.ok) {
            syncAllOpenTabsRef.current();
            if (FILE_MUTATORS.has(call.name) && targetPath) {
              const absPath = resolveFsPath(targetPath, effRoot);
              let afterContent = "";
              try {
                afterContent = await invoke<string>("fs_read_file", { path: absPath });
              } catch {
                afterContent = "";
              }
              patchActivity(id, { diff: computeLineDiff(beforeContent ?? "", afterContent) });
              void openFileInEditor(absPath);
            }
          }
        }


        // Runaway guard: identical failing calls across consecutive rounds.
        // A round with ANY success proves progress — reset the streak.
        const anySuccess = calls.some(({ key }) => resultsByKey.get(key)?.ok === true);
        const failSig = calls
          .filter(({ key }) => resultsByKey.get(key)?.ok === false)
          .map(({ call }) => `${call.name}:${JSON.stringify(call.arguments)}`)
          .sort()
          .join("|");
        if (failSig && failSig === lastFailSig && !anySuccess) {
          failStreak++;
          if (failStreak >= 4) {
            setError(t("app.repeatedToolFailure"));
            break;
          }
        } else {
          lastFailSig = failSig;
          failStreak = failSig ? 1 : 0;
        }

        // Per-tool failure accounting. Success resets a tool's strike count
        // (a tool that recovers is never benched); reaching the limit only
        // benches THAT tool — the turn continues with everything else. Hard
        // stop only if the model keeps hammering benched tools, or nothing
        // succeeds despite many failures.
        for (const [key, r] of resultsByKey) {
          const tool = key.slice(0, key.indexOf(":"));
          if (r.ok) {
            totalSuccesses++;
            toolFailCounts.delete(tool);
          } else if (!bannedTools.has(tool)) {
            totalFails++;
            toolFailCounts.set(tool, (toolFailCounts.get(tool) ?? 0) + 1);
          }
        }
        for (const [tool, count] of toolFailCounts) {
          if (count >= TOOL_FAIL_LIMIT) bannedTools.add(tool);
        }
        if (bannedTools.size > 0) {
          agentHistory.push({
            role: "user",
            content: `Tools disabled for the rest of this turn after repeated failures: ${[
              ...bannedTools,
            ].join(", ")}. Do NOT call them again — use other tools, or summarize what you know and answer directly.`,
          });
        }
        if (
          bannedToolCalls >= BANNED_TOOL_CALL_LIMIT ||
          (totalFails >= 12 && totalSuccesses === 0)
        ) {
          setError(
            `Too many tool failures this turn (${totalFails} failed, ${totalSuccesses} succeeded${
              bannedTools.size > 0 ? `; disabled: ${[...bannedTools].join(", ")}` : ""
            }). Stopped to avoid an endless loop — try rephrasing or check the target system.`
          );
          break;
        }

        // Route results back in the original call order.
        const nativeResults: Message[] = [];
        const resultBlocks: string[] = [];
        const resultImages: string[] = [];
        for (const { call, native, key } of calls) {
          const result = resultsByKey.get(key);
          if (!result) continue;
          // Truncate large outputs before they enter the model's context.
          const output = truncateToolOutput(result.output);
          const images = result.images?.length ? result.images : undefined;
          if (images) resultImages.push(...images);
          if (native) {
            nativeResults.push({
              role: "tool",
              content: output,
              toolCallId: call.id,
              toolName: call.name,
              ...(images ? { images } : {}),
            });
          } else {
            resultBlocks.push(formatToolResult({ ...result, output }));
          }
        }

        // Send the tool results back to the model and loop.
        if (nativeResults.length > 0) {
          agentHistory.push(...nativeResults);
        }
        if (resultBlocks.length > 0) {
          agentHistory.push({
            role: "user",
            content: resultBlocks.join(NL + NL),
            ...(resultImages.length ? { images: resultImages } : {}),
          });
        }
      }

      // Commit whatever visible text accumulated across all rounds. Flush the
      // throttled renderer first, otherwise the final chunk — which has not
      // been rendered yet — would be missing from the committed message.
      flushStreamingAssistantContent(runId);
      if (runId !== streamRunRef.current) {
        // A newer run took over while this one was unwinding — its bubble
        // owns the chat now, so this run must not write to it.
        return;
      }
      // Derive the committed text from the complete raw text so nothing can be
      // lost, even if the last frame was never rendered.
      const finalVisible = stabilizeStreamingMarkdown(
        stripToolCalls(streamRawRef.current.slice(answerStartRef.current)),
      ).trim();
      if (finalVisible) {
        setLastAssistantContent(finalVisible);
      } else if (ranTools > 0) {
        // Tools ran but the model never narrated — show a concise summary
        // instead of a misleading "empty response" error.
        setLastAssistantContent(
          `Done — ${ranTools} file operation${ranTools === 1 ? "" : "s"} completed.`
        );
      } else if (sawRawOutput) {
        // The model said something, but it was all tool markup we could not
        // map to a known tool. Surface that instead of a generic error.
        setError(
          "The model responded, but its tool calls could not be recognized. Try a different model, or rephrase so it answers in plain text."
        );
        removeEmptyAssistant();
      } else {
        setError(
          "The model returned an empty response. Check the model name and endpoint in Settings (Ctrl+B)."
        );
        removeEmptyAssistant();
      }
    } catch (err) {
      if (runId !== streamRunRef.current) {
        // Superseded by a newer run — leave the chat to the newer run.
        return;
      }
      if (abortCtrl.signal.aborted) {
        // User stopped the generation; keep partial output. Flush first so the
        // text that has not been rendered yet is not lost.
        flushStreamingAssistantContent(runId);
        // Derive the partial text from the complete raw text so nothing is
        // lost, even if the last frame was never rendered.
        const partial = stripToolCalls(streamRawRef.current.slice(answerStartRef.current)).trim();
        if (partial) {
          setLastAssistantContent(partial);
        } else {
          removeEmptyAssistant();
        }
      } else {
        const msg = err instanceof Error ? err.message : "Failed to reach the AI provider.";
        setError(msg);
        removeEmptyAssistant();
      }
    } finally {
      flushStreamingAssistantContent(runId);
      if (runId === streamRunRef.current) {
        // Only the current run may tear down the shared streaming state; a
        // superseded run would otherwise cancel the newer run's request.
        setIsLoading(false);
        streamControllerRef.current = null;
        approvalRef.current?.resolve(false);
        approvalRef.current = null;
        setPendingApproval(null);
        questionRef.current?.resolve(null);
        questionRef.current = null;
        setPendingQuestion(null);
      }
    }
  };

  // Latest sendMessage for the queue drainer, without re-running the effect
  // every time the (huge) function identity changes.
  const sendQueuedMessage = useEffectEvent((item: QueuedMessage) => {
    void sendMessage(item.text, item.context ?? "", item.attachments ?? []);
  });

  // Drain the queue one message at a time once the agent is idle again.
  useEffect(() => {
    if (isLoading || queuedMessages.length === 0) return;
    const [next] = queuedMessages;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hand off to the next run
    setQueuedMessages((prev) => prev.slice(1));
    sendQueuedMessage(next);
  }, [isLoading, queuedMessages]);


  const handleAnalyzeProject = () => {
    if (!workspaceRoot) {
      setError("Open a workspace folder first, then run Analyze Project.");
      return;
    }
    void sendMessage(
      `Analyze the project at "${workspaceRoot}" in depth: identify the stack, entry points, key modules and their roles, and how data flows between them. Use list_dir, read_file and search_files as needed, then summarize the architecture plus anything that looks risky or unfinished.`
    );
  };

  /** Export the active chat session as JSON via a save dialog (Context menu). */
  const handleSaveSession = async () => {
    try {
      const path = await saveDialog({
        title: "Save chat session",
        defaultPath: `struct-session-${new Date().toISOString().slice(0, 10)}.json`,
        filters: [{ name: "JSON", extensions: ["json"] }],
      });
      if (!path) return; // user cancelled
      const payload = {
        exportedAt: new Date().toISOString(),
        workspaceRoot,
        provider: settings.provider,
        model: settings.model,
        messages: messages.map((m) => ({ role: m.role, content: m.content })),
        activities,
      };
      await invoke("fs_write_file", { path, content: JSON.stringify(payload, null, 2) });
    } catch (e) {
      setError(`Failed to save session: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
const handleAnimationComplete = () => {
  console.log('Animation completed!');
};

  /** Real provider brand for the agent that is currently answering, so each
   *  message/thinking row can show the matching logo (OpenAI, Claude, …). */
  /** Per-message agent identity: prefers the snapshot stored on the message so
   *  older replies keep their own logo, falling back to the chat's current
   *  provider for messages saved before provider tracking existed. */
  const messageProvider = (msg: Message): ProviderId =>
    msg.provider ?? settings.provider;
  const brandForMessage = (msg: Message) =>
    brandForAgent(
      messageProvider(msg),
      msg.model ?? (msg.provider ? "" : settings.model),
    );
  const labelForMessage = (msg: Message) =>
    providerById(messageProvider(msg)).label;



  return (
    <div className="relative flex h-screen flex-col overflow-hidden bg-[var(--bg-base)] text-[var(--text-primary)] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">

        <InfoPanel isOpen={infoPanelOpen} onClose={() => setInfoPanelOpen(false)} />
        <PrivacyPolicy isOpen={privacyPolicyOpen} onClose={() => setPrivacyPolicyOpen(false)} />
        {/* Context-window breakdown — rendered at root (not inside the top
            toolbar) so its fixed z-[80] layer isn't trapped under the
            toolbar's z-20 stacking context, where the composer painted
            over it. */}
        {ctxPanelOpen && (
          <>
            <div
              className="fixed inset-0 z-[79] bg-black/30"
              aria-hidden="true"
              onClick={() => setCtxPanelOpen(false)}
            />
            <div
              className="fixed inset-0 z-[80] flex items-start justify-center p-4 pt-[10vh]"
              onClick={() => setCtxPanelOpen(false)}
            >
              <div
                className="w-[min(94vw,640px)]"
                onClick={(e) => e.stopPropagation()}
              >
                <ContextWindowVisualizer
                  modelName={`${settings.model || spec.label} · ${formatTokens(ctxLimit)}`}
                  maxTokens={ctxLimit}
                  segments={ctxSegments}
                  title={ctxIsReal ? "Context window" : "Context window [Estimated]"}
                  className="max-w-none z-10"
                  settings={settings}
                  onModelChange={handlePromptModelChange}
                />
                <p className="mt-2 text-center text-[10.5px] text-[var(--text-muted)]">
                  {ctxIsReal
                    ? "Exact prompt tokens reported by the provider."
                    : "Estimated from message length — exact numbers appear after the next reply."}
                </p>
              </div>
            </div>
          </>
        )}
        {pendingQuestion && (
          <QNA
            key={pendingQuestion.id}
            question={pendingQuestion}
            onSubmit={(answer) => answerQuestion(answer)}
            onCancel={() => answerQuestion(null)}
          />
        )}
        {updateNotification && (
          <UpdateNotification
            result={updateNotification.result}
            available={updateNotification.result.isUpdateAvailable}
            onDismiss={handleDismissUpdate}
          />
        )}
        {updateStatus && (
          <div
            role="status"
            className="panel-in fixed bottom-4 left-1/2 z-[95] -translate-x-1/2 rounded-lg border border-(--border) bg-(--bg-elevated) px-3.5 py-2 text-[11.5px] text-(--text-secondary) shadow-lg"
          >
            {updateStatus}
          </div>
        )}
        <Tab2 isOpen={Tab2Open} onClose={() => setTab2Open(false)} />
        {settingsOpen && (
        <SettingsPanel
          open={settingsOpen}
          settings={uiSettings}
          onChange={updateUiSettings}
          aiSettings={settings}
          onAiChange={handleSaveSettings}
          onSelectLocalModel={handleSelectLocalModel}
          initialSection={settingsSection}
          onClose={() => setSettingsOpen(false)}
          account={account}
          accountProfile={accountProfile}
          accountLoading={accountLoading}
          onAccountRefresh={() => void refreshAccount()}
          onOpenTeams={() => {
            setSettingsOpen(false);
            setMainView("teams");
          }}
          workspaceRoot={workspaceRoot}
        />
        )}
        <div className="relative flex min-h-0 flex-1 overflow-hidden">
          <ChatHistorySidebar
            isOpen={historySidebarOpen}
            onToggleHistory={() => setHistorySidebarOpen((open) => !open)}
            onClose={() => setHistorySidebarOpen(false)}
            sessions={sessions}
            activeSessionId={activeSessionId}
            onSelectSession={selectSession}
            onNewChat={newChat}
            onDeleteSession={deleteSession}
            signedIn={signedIn}
            workspaceRoot={workspaceRoot}
            recentProjects={recentFolders}
            onOpenWorkspace={() => void openWorkspaceFolder()}
            onSelectProject={selectWorkspaceFolder}
            contextEntries={contextEntries}
            pinnedPaths={pinnedPaths}
            onPinFile={togglePinFile}
            onAnalyzeProject={handleAnalyzeProject}
            onOpenTeams={() => setMainView("teams")}
            teamsActive={mainView === "teams"}
            onSaveSession={() => void handleSaveSession()}
            onOpenInfoPanel={() => {
              setSettingsOpen(false);
              setInfoPanelOpen(true);
            }}
            onOpenTab2={() => setTab2Open(true)}
            onPROMOpen={() => setPROMOpen(true)}
            isPROMOpen={PROMOpen}
            onPROMClose={() => setPROMOpen(false)}
            onOpenAiSettings={() => {
              setInfoPanelOpen(false);
              setPrivacyPolicyOpen(false);
              setSettingsSection("ai");
              setSettingsOpen(true);
            }}
            onOpenSettings={() => {
              setInfoPanelOpen(false);
              setPrivacyPolicyOpen(false);
              setSettingsOpen(true);
            }}
            onOpenPlugins={() => {
              setInfoPanelOpen(false);
              setPrivacyPolicyOpen(false);
              setSettingsSection("plugins");
              setSettingsOpen(true);
            }}
            onOpenAccount={() => {
              setInfoPanelOpen(false);
              setPrivacyPolicyOpen(false);
              setSettingsSection("account");
              setSettingsOpen(true);
            }}
            onOpenCommandPalette={() => setCommandPaletteOpen(true)}
            onCheckForUpdates={() => void runUpdateCheck(true)}
          />
          <main className="flex min-w-0 flex-1 flex-col overflow-hidden bg-[var(--bg-base)]">
            {/* --- CONTEXT STRIP --- */}
            {/* relative z-20 keeps it ABOVE the scroll fade so it stays visible/clickable */}
            <div
              className="relative z-20 flex shrink-0 items-center gap-3 overflow-x-auto whitespace-nowrap bg-root py-1.5 pl-2 pr-5 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              data-debug="context-strip"
            >
              {/* Chat panel toggle — reopens/closes history now that the railbar is gone. */}
              {/* <button
                type="button"
                onClick={() => setHistorySidebarOpen((v) => !v)}
                title={historySidebarOpen ? "Close chat history" : "Open chat history (Ctrl+Shift+H)"}
                aria-label={historySidebarOpen ? "Close chat history" : "Open chat history"}
                aria-expanded={historySidebarOpen}
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors ${
                  historySidebarOpen
                    ? "bg-(--fill-2) text-[var(--text-primary)]"
                    : "text-[var(--text-muted)] hover:bg-(--fill-1) hover:text-[var(--text-primary)]"
                }`}
              >
                <IoMenu size={15} />
              </button> */}
             
              <div className="flex items-center gap-1 rounded bg-(--fill-1) px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)] hover:bg-(--fill-2)">
                <button
                  type="button"
                  onClick = {openWorkspaceFolder}
                  className="flex items-center gap-2"
                >
                  <IoFolderOutline />
                  {shortPath(workspaceRoot)}
                </button>
              </div>
              <div className="relative shrink-0">
                <button
                  ref={viewBtnRef}
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={viewMenuOpen}
                  onClick={() => {
                    if (viewMenuOpen) {
                      setViewMenuOpen(false);
                      return;
                    }
                    const rect = viewBtnRef.current?.getBoundingClientRect();
                    if (rect) {
                      const w = 168;
                      setViewMenuPos({
                        top: rect.bottom + 6,
                        left: Math.max(8, Math.min(rect.left, window.innerWidth - w - 8)),
                      });
                    }
                    setViewMenuOpen(true);
                  }}
                  className="flex items-center gap-1 rounded bg-(--fill-1) px-2 py-1 text-[10.5px] text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
                >
                  {mainView === "chat"
                    ? "Chat"
                    : mainView === "browser"
                      ? "Browser"
                      : mainView === "swarm"
                        ? "Swarm"
                        : mainView === "teams"
                          ? "Teams"
                          : "Editor"}
                  <span aria-hidden className="text-[8px] opacity-60">▼</span>
                </button>
                {viewMenuOpen &&
                  viewMenuPos &&
                  createPortal(
                    <>
                      <div className="fixed inset-0 z-[190]" onClick={() => setViewMenuOpen(false)} />
                      <div
                        role="menu"
                        aria-label="Switch view"
                        style={{ top: viewMenuPos.top, left: viewMenuPos.left }}
                        className="fixed z-[200] w-42 rounded-md bg-[var(--bg-elevated)] p-1 shadow-xl ring-1 ring-white/10"
                      >
                        {(
                          [
                            ["chat", "Agent"],
                            ["browser", browserTabs.length ? `Browser · ${browserTabs.length}` : "Browser"],
                            ["media", "Editor"],
                            ["swarm", swarmAgents.length ? `Swarm · ${swarmAgents.length}` : "Swarm"],
                          ] as Array<["chat" | "browser" | "media" | "swarm", string]>
                        ).map(([view, label]) => (
                          <button
                            key={view}
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setMainView(view);
                              setViewMenuOpen(false);
                            }}
                            className={`flex w-full items-center gap-2 rounded-[3px] px-2 py-[5px] text-left text-[12px] transition-colors hover:bg-(--fill-1) ${
                              mainView === view ? "text-[var(--text-primary)]" : "text-[var(--text-secondary)]"
                            }`}
                          >
                            <span className={`h-1.5 w-1.5 rounded-full ${mainView === view ? "bg-(--accent)" : "bg-transparent"}`} />
                            {label}
                          </button>
                        ))}
                      </div>
                    </>,
                    document.body,
                  )}
              </div>
              <button
                type="button"
                onClick={() => void openDesktopWindow()}
                title="Open the live view of the agents' virtual desktops in its own window"
                className="flex shrink-0 items-center gap-1 rounded bg-(--fill-1) px-2 py-1 text-[10.5px] text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
              >
                <IoDesktopOutline size={12} />
                VNC
              </button>
              {activeEditorPath && (
                <div className="flex items-center gap-1 rounded border border-(--border) bg-(--fill-1) px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                  <span>
                  </span> {shortPath(activeEditorPath)}
                </div>
              )}
              {!workspaceRoot && homeRoot && (
                <div
                  className="flex items-center gap-1 rounded border border-(--border) bg-(--fill-1) px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]"
                  title={`Default working directory: ${homeRoot}`}
                >
                  <span><IoFolderOutline/>
                  </span> ~
                </div>
              )}
              {!workspaceRoot && !activeEditorPath && !homeRoot && (
                <span className="text-[var(--text-secondary)] text-[10px]">N/A</span>
              )}
              {/* Context-window usage — lives with the chat (it used to be a
                  dropdown inside the top-menu provider pill) and ticks up live
                  while a reply streams. Can be hidden in Settings → Chat. */}
              {uiSettings.showContextBadge !== false && (
              <div className="ml-auto flex shrink-0 items-center pl-4 bg-(--fill-2) rounded-lg px-2 hover:bg-(--fill-3)">
                <button
                  type="button"
                  onClick={() => setCtxPanelOpen((v) => !v)}
                  aria-expanded={ctxPanelOpen}
                  aria-label="Show context window breakdown"
                  title="Context window usage — click for the full breakdown"
                  className="flex items-center gap-2 rounded-md px-1.5 py-0.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--accent)"
                >
                  <span className="text-[10.5px] font-medium text-[var(--text-muted)]">Context</span>
                  <span
                    className="tabular-nums text-[10px] text-[var(--text-secondary)]"
                    title={`${
                      ctxIsReal
                        ? "Exact prompt tokens the provider reported for this conversation"
                        : "Prompt tokens estimated from message length"
                    } vs. ${contextLimitLabel(ctxLimitInfo).replace(/^Context window:\s*/, "context window: ")}`}
                  >
                    {ctxIsReal ? "" : "~"}
                    {formatTokens(ctxTokens)} / {ctxLimitInfo.source === "estimate" ? "≈" : ""}
                    {formatTokens(ctxLimit)}
                  </span>
                  <div className="h-1 w-14 shrink-0 overflow-hidden rounded-full bg-(--fill-2)">
                    <div
                      className={`h-full rounded-full transition-all ${
                        ctxPct > 85 ? "bg-[var(--danger)]" : ctxPct > 60 ? "bg-[var(--warning)]" : "bg-(--accent)"
                      }`}
                      style={{ width: `${Math.max(3, ctxPct)}%` }}
                    />
                  </div>
                  <span className="tabular-nums text-[10px] text-[var(--text-faint)]">{ctxPct}%</span>
                </button>

              </div>
              )}
            </div>

            {/* Editor stays mounted (hidden) across view switches so an
                in-progress edit — doc, adjustments, strokes, trim, pan,
                undo history — survives a trip to Chat and back. */}
            <div className={mainView === "media" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
              <MediaEditor
              visible={mainView === "media"}
              defaultVideoCrf={uiSettings.mediaVideoCrf}
              defaultExportSpeed={uiSettings.mediaExportSpeed}
              onAiEdit={(prompt) => aiEditOpenMedia(prompt)}
              onAiGenerate={(kind, prompt) => generateOpenMedia({ kind, prompt }).then((r) => r.path ?? "")}
            />
            </div>
            <BrowserPreview
              visible={mainView === "browser"}
              tabs={browserTabs}
              activeTabId={activeBrowserTabId}
              onSelectTab={setActiveBrowserTabId}
              onOpenTab={openBrowserPreview}
              onCloseTab={closeBrowserTab}
              onNavigateTab={navigateBrowserTab}
            />
            {mainView === "swarm" && (
              <div className="min-h-0 flex-1 overflow-y-auto">
                <div className="mx-auto w-full max-w-3xl px-6 py-7">
                  <div className="mb-5 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[var(--text-muted)]">
                        Agent swarm
                      </p>
                      <h2 className="mt-1 text-[16px] font-medium text-[var(--text-primary)]">
                        Sub-agents working in parallel
                      </h2>
                      <p className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
                        {swarmAgents.length === 0
                          ? "No swarm is running"
                          : swarmRunning > 0
                            ? `${swarmRunning} running · ${swarmAgents.length} total`
                            : `${swarmAgents.length} agent${swarmAgents.length === 1 ? "" : "s"} finished`}
                      </p>
                    </div>
                    {swarmAgents.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setSwarmAgents([]);
                          setMainView("chat");
                        }}
                        className="shrink-0 rounded-md bg-(--fill-1) px-2.5 py-1 text-[11px] text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
                      >
                        Dismiss
                      </button>
                    )}
                  </div>

                  {swarmAgents.length > 0 && (
                  <div className="rounded-xl border border-(--border) bg-(--fill-0) p-3">
                    <AgentRelay
                      agents={swarmAgents.map((agent) => ({
                        id: agent.id,
                        name: agent.name,
                        task:
                          agent.status === "running"
                            ? `${agent.tools} tool${agent.tools === 1 ? "" : "s"}`
                            : agent.status === "done"
                              ? "Done"
                              : "Failed",
                        color:
                          agent.status === "done"
                            ? "var(--success)"
                            : agent.status === "failed"
                              ? "var(--danger)"
                              : "var(--accent)",
                      }))}
                      value={swarmSelected}
                      onChange={setSwarmSelected}
                      label="Swarm"
                      showTasks
                      width={420}
                      className="mx-auto"
                    />
                  </div>
                  )}

                  {selectedSwarmAgent && (
                    <div className="mt-4 rounded-lg border border-(--border) bg-(--fill-0) p-4">
                      <div className="flex items-center justify-between gap-2">
                        <p className="min-w-0 truncate text-[13px] font-medium text-[var(--text-primary)]">
                          {selectedSwarmAgent.name}
                        </p>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[9.5px] uppercase tracking-[0.08em] ${
                            selectedSwarmAgent.status === "done"
                              ? "bg-[color-mix(in_srgb,var(--success)_14%,transparent)] text-[var(--success)]"
                              : selectedSwarmAgent.status === "failed"
                                ? "bg-[color-mix(in_srgb,var(--danger)_14%,transparent)] text-[var(--danger)]"
                                : "bg-(--accent-soft) text-(--accent)"
                          }`}
                        >
                          {selectedSwarmAgent.status}
                        </span>
                      </div>
                      {selectedSwarmAgent.task && (
                        <p className="mt-1.5 text-[11.5px] leading-5 text-[var(--text-secondary)]">
                          {selectedSwarmAgent.task}
                        </p>
                      )}
                      <div className="mt-2 flex flex-wrap gap-1.5 text-[10px] text-[var(--text-faint)]">
                        <span className="rounded bg-(--fill-1) px-1.5 py-0.5">
                          {selectedSwarmAgent.tools} tool
                          {selectedSwarmAgent.tools === 1 ? "" : "s"} used
                        </span>
                        {selectedSwarmAgent.desktop && (
                          <span className="rounded bg-(--fill-1) px-1.5 py-0.5">
                            desktop {selectedSwarmAgent.desktop}
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="mt-4 flex flex-col gap-1">
                    {swarmAgents.map((agent) => (
                      <button
                        key={agent.id}
                        type="button"
                        onClick={() => setSwarmSelected(agent.id)}
                        className={`flex items-center gap-2 rounded-md px-2.5 py-2 text-left transition ${
                          agent.id === swarmSelected ? "bg-(--fill-2)" : "hover:bg-(--fill-1)"
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                            agent.status === "done"
                              ? "bg-[var(--success)]"
                              : agent.status === "failed"
                                ? "bg-[var(--danger)]"
                                : "animate-pulse bg-(--accent)"
                          }`}
                        />
                        <span className="min-w-0 flex-1 truncate text-[12px] text-[var(--text-primary)]">
                          {agent.name}
                        </span>
                        <span className="shrink-0 text-[10px] text-[var(--text-faint)]">
                          {agent.tools} tools · {agent.status}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
            {mainView === "teams" && (
              <div className="flex min-h-0 flex-1 flex-col">
                <CollaborativeTab settings={settings} onOpenChat={() => setMainView("chat")} />
              </div>
            )}
            {mainView === "chat" && (
            <>
            <div
              ref={scrollRef}
              onScroll={handleScroll}
              className="relative min-h-0 flex-1 overflow-y-auto"
              data-debug="chat-scroll"
            >
              {messages.length === 0 ? (
                <div className="relative flex min-h-full items-center justify-center px-6 my-4">
                  <div className="msg-in relative z-0 w-full pb-24 text-center" data-debug="welcome-wrap">
                     
                     <BlurText
                          text="Your wish is my command"
                          effect="blur"
                          animateBy="letters"
                          direction="top"
                          trigger="view"
                          delay={100}
                          stepDuration={0.45}
                          blur={10}
                          distance={50}
                          onAnimationComplete={handleAnimationComplete}
                          className="text-2xl mb-8 mx-auto"
                          loop={false}
                          loopDelay={1}
                          focusOnHover={false}
                        />
                    

                    <div className="mx-auto mt-2 w-full max-w-lg grid grid-cols-2 gap-3 text-left py-10 ">
                      
                      <button
                        type="button"
                        onClick={() => {
                          void openWorkspaceFolder();
                        }}
                        className="rounded-xl border border-transparent bg-(--fill-2) px-3.5 py-2.5 text-left transition  hover:bg-(--fill-3)"
                      >
                        <span className="block text-[12.5px] text-[var(--text-primary)]">
                          Open a folder</span>
                        <span className="mt-0.5 block text-[11.5px] leading-4 text-[var(--text-muted)]">
                          Start work on a project</span>
                      </button>
                    
                      
                      {[
                        {
                          label: "Summarize my project",
                          desc: "A quick overview of what's here",
                          prompt: "Summarize my project in small details",
                        },
                        {
                          label: "Find and fix bugs",
                          desc: "Scan for issues and apply fixes",
                          prompt: "Find and fix bugs and make sure they aren't repeated again",
                        },
                        {
                          label: "Write a new feature",
                          desc: "Describe it and Struct builds it",
                          prompt: "Write a new feature in my code",
                        },
                      ].map((card) => (
                        // <BorderBeam size=  "line">
                        <button
                          key={card.label}
                          type="button"
                          onClick={() => setMessage(card.prompt)}
                          className="rounded-xl bg-(--fill-2) px-3.5 py-2.5 text-left transition hover:border-(--border) hover:bg-(--fill-3)"
                        >
                           <span className="block text-[12.5px] text-[var(--text-primary)]">
                            {card.label}
                            {/*<BlurText
                          text={card.label}
                          effect="blur"
                          animateBy="letters"
                          direction="top"
                          trigger="view"
                          delay={150}
                          stepDuration={0.30}
                          blur={10}
                          distance={50}
                          onAnimationComplete={handleAnimationComplete}
                          className="w-full"
                          loop={false}
                          loopDelay={3}
                          focusOnHover={false}
                        />*/}</span>
                          <span className="mt-0.5 block text-[11.5px] leading-4 text-[var(--text-muted)]">
                             {card.desc}{/*<BlurText
                          text={card.desc}
                          effect="blur"
                          animateBy="letters"
                          direction="top"
                          trigger="view"
                          delay={120}
                          stepDuration={0.35}
                          blur={10}
                          distance={50}
                          onAnimationComplete={handleAnimationComplete}
                          className="w-full"
                          loop={false}
                          loopDelay={2}
                          focusOnHover={false}
                        />*/}</span>
                        </button>
                        // </BorderBeam>
                      ))}
                    </div>

                    
                  </div>
                </div>
              ) : (
                <div className="chat-column mx-auto w-full max-w-3xl px-6 py-10">
                  <div className="space-y-8">
                    {messages.map((msg, index) => (
                      <div key={index} className="msg-in">
                        {msg.role === "user" ? (
                          <div className="flex justify-end">
                            <div className="flex max-w-[85%] flex-col items-end gap-1.5">
                              {msg.attachments && msg.attachments.length > 0 && (
                                <div className="flex flex-wrap justify-end gap-1.5">
                                  {msg.attachments.map((file, fileIndex) => (
                                    <span
                                      key={`${file.path}-${fileIndex}`}
                                      title={file.path}
                                      className="inline-flex max-w-[260px] items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-[11.5px] font-medium text-[var(--text-secondary)] shadow-sm"
                                    >
                                      {file.kind === "folder" ? (
                                        <svg
                                          width="13"
                                          height="13"
                                          viewBox="0 0 16 16"
                                          fill="none"
                                          aria-hidden="true"
                                          className="shrink-0 text-[var(--text-muted)]"
                                        >
                                          <path
                                            d="M2.5 4.5C2.5 3.67 3.17 3 4 3H6.2L7.6 4.7H12C12.83 4.7 13.5 5.37 13.5 6.2V11.5C13.5 12.33 12.83 13 12 13H4C3.17 13 2.5 12.33 2.5 11.5V4.5Z"
                                            stroke="currentColor"
                                            strokeWidth="1.35"
                                            strokeLinejoin="round"
                                          />
                                        </svg>
                                      ) : (
                                        <svg
                                          width="13"
                                          height="13"
                                          viewBox="0 0 16 16"
                                          fill="none"
                                          aria-hidden="true"
                                          className="shrink-0 text-[var(--text-muted)]"
                                        >
                                          <path
                                            d="M9.5 2H4.5C3.67 2 3 2.67 3 3.5V12.5C3 13.33 3.67 14 4.5 14H11.5C12.33 14 13 13.33 13 12.5V5.5L9.5 2Z"
                                            stroke="currentColor"
                                            strokeWidth="1.4"
                                            strokeLinejoin="round"
                                          />
                                          <path
                                            d="M9.5 2V5.5H13"
                                            stroke="currentColor"
                                            strokeWidth="1.4"
                                            strokeLinejoin="round"
                                          />
                                        </svg>
                                      )}
                                      <span className="truncate">{file.name}</span>
                                    </span>
                                  ))}
                                </div>
                              )}
                              {msg.content.trim().length > 0 && (
                                <div className="whitespace-pre-wrap text-balance rounded-2xl bg-(--fill-2) px-4 py-2.5 text-[length:var(--chat-font-size,14px)] leading-[var(--chat-line-height,1.6)] text-[var(--text-primary)] shadow-xs">
                                  {msg.content}
                                </div>
                              )}
                            </div>
                          </div>
                        ) : isLoading &&
                          index === messages.length - 1 &&
                          msg.content.trim().length === 0 ? (
                          <div className="py-1.5 text-[var(--text-muted)]">
                            <div className="mb-2 flex items-center gap-2">
                              <BrandMark brand={brandForMessage(msg)} name={labelForMessage(msg)} size={22} />
                              <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                                {labelForMessage(msg)}
                              </span>
                            </div>
                            <ReasoningPanel
                              text={msg.reasoning}
                              live={isLoading && index === messages.length - 1}
                            />
                            <AgenticActivity
                              items={activities.filter((item) => item.messageIndex === index)}
                              pending={pendingApproval?.messageIndex === index ? pendingApproval : null}
                              onApprove={handleApproveTool}
                              onDeny={handleDenyTool}
                            />
                          </div>
                        ) : (
                          
                          <div className="group/msg min-w-0">

                            <div className="mb-2 flex items-center gap-2">
                              <BrandMark brand={brandForMessage(msg)} name={labelForMessage(msg)} size={22} />
                              <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                                {labelForMessage(msg)}
                              </span>
                            </div>
                            <div className="text-[length:var(--chat-font-size,14px)] leading-[var(--chat-line-height,1.6)] text-[var(--text-primary)]">
                              <Markdown content={msg.content} />
                              
                              {isLoading && index === messages.length - 1 && (
                                <span className="stream-caret" aria-hidden />
                              )}
                              
                            </div>
                            <ReasoningPanel
                              text={msg.reasoning}
                              live={isLoading && index === messages.length - 1}
                            />
                            <AgenticActivity
                              items={activities.filter((item) => item.messageIndex === index)}
                              pending={pendingApproval?.messageIndex === index ? pendingApproval : null}
                              onApprove={handleApproveTool}
                              onDeny={handleDenyTool}
                            />
                            <div className="mt-1.5 flex items-center gap-0.5 opacity-0 transition-opacity group-hover/msg:opacity-100">
                              <MessageAction
                                label={t("app.copy")}
                                onClick={() => {
                                  void navigator.clipboard.writeText(msg.content);
                                }}
                              >
                                <IoCopyOutline size={13} />
                              </MessageAction>
                              <MessageAction label={t("app.feedbackGood")} onClick={() => sendFeedback("good")}>
                                <IoThumbsUpSharp size={13} />
                              </MessageAction>
                              <MessageAction label={t("app.feedbackBad")} onClick={() => sendFeedback("bad")}>
                                <IoThumbsDownSharp size={13} />
                              </MessageAction>
                              <MessageAction label={t("app.feedbackReport")} onClick={() => sendFeedback("report")}>
                                <IoAlertSharp size={13} />
                              </MessageAction>
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
            {error && (
              <div className="relative z-20 mx-auto w-full max-w-3xl px-5 pt-2">
                <div className="rounded-lg border border-red-500/20 bg-red-500/[0.08] px-3.5 py-2 text-[12.5px] leading-5 text-[var(--danger)]">
                  {error}
                </div>
              </div>
            )}
            </>
            )}
            {/* Single shared composer: docks under Chat and Media (the
                Media editor shows it as its prompt dock, with a
                media-aware placeholder). Hidden in Browser and Teams views
                (Teams has its own thread composer). */}
            {mainView !== "browser" && mainView !== "teams" && (
            <div className="relative z-20 shrink-0 px-5 pb-3 pt-2">
              <div ref={replyHostRef} className="chat-column relative mx-auto w-full max-w-3xl">
                      {/* Agent reply peek while in the Media editor: latest
                          assistant message + recent tool activity, floating
                          above the dock so the canvas stays unobstructed.
                          Dismissing is per-message; a new reply reopens it. */}
                      {mainView === "media" &&
                        (() => {
                          let lastIdx = -1;
                          for (let i = messages.length - 1; i >= 0; i--) {
                            if (messages[i].role === "assistant") {
                              lastIdx = i;
                              break;
                            }
                          }
                          let lastUserIdx = -1;
                          for (let i = messages.length - 1; i >= 0; i--) {
                            if (messages[i].role === "user") {
                              lastUserIdx = i;
                              break;
                            }
                          }
                          const lastText = lastIdx >= 0 ? (messages[lastIdx].content || "").trim() : "";
                          // A newer user message than the last reply: the answer
                          // is still pending. Showing the OLD reply here reads as
                          // if the model answered your new question as you, so
                          // show a waiting state instead.
                          const pending =
                            isLoading &&
                            (lastUserIdx > lastIdx ||
                              (lastIdx === messages.length - 1 && !lastText));
                          if ((!isLoading && !lastText && !pending) || dismissedReplyIdx === lastIdx) return null;
                          const lastQuestion =
                            lastUserIdx >= 0 ? (messages[lastUserIdx].content || "").trim() : "";
                          const acts = activities.filter((a) => a.messageIndex === lastIdx).slice(-3);
                          return (
                            <div
                              ref={replyPanelRef}
                              aria-label="Agent reply"
                              style={
                                replyBox
                                  ? {
                                      left: replyBox.left,
                                      top: replyBox.top,
                                      width: replyBox.width,
                                      height: replyBox.height,
                                    }
                                  : undefined
                              }
                              onPointerMove={moveReplyDrag}
                              onPointerUp={endReplyDrag}
                              className={`absolute z-30 rounded-xl border border-(--border-strong) bg-(--bg-elevated)/90 p-3 shadow-2xl backdrop-blur ${replyBox ? "flex flex-col" : "bottom-full left-0 mb-2 w-[min(430px,92%)]"}`}
                            >
                              <div
                                className="mb-1.5 flex cursor-grab touch-none select-none items-center gap-1.5 active:cursor-grabbing"
                                onPointerDown={startReplyDrag("move")}
                                onDoubleClick={resetReplyBox}
                                title="Drag to move · double-click to reset position"
                              >
                                <span
                                  className={`h-1.5 w-1.5 rounded-full ${isLoading ? "animate-pulse bg-emerald-400" : "bg-emerald-500/70"}`}
                                />
                                <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                                  {pending ? "Waiting for agent" : isLoading ? "Agent working" : "Agent reply"}
                                </span>
                                <button
                                  type="button"
                                  aria-label="View reply in Chat"
                                  onClick={() => setMainView("chat")}
                                  className="ml-auto rounded px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)] transition hover:bg-(--fill-1) hover:text-[var(--text-primary)]"
                                >
                                  View in Chat
                                </button>
                                <button
                                  type="button"
                                  aria-label="Dismiss reply"
                                  onClick={() => setDismissedReplyIdx(lastIdx)}
                                  className="rounded px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)] transition hover:bg-(--fill-1) hover:text-[var(--text-primary)]"
                                >
                                  ✕
                                </button>
                              </div>
                              {lastQuestion && (
                                <div className="mb-1.5 truncate text-[10.5px] italic text-[var(--text-faint)]" title={lastQuestion}>
                                  You: {lastQuestion.slice(0, 160)}
                                </div>
                              )}
                              {acts.length > 0 && (
                                <div className="mb-1.5 flex flex-col gap-0.5">
                                  {acts.map((a) => (
                                    <div key={a.id} className="flex items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
                                      <span
                                        className={`h-1 w-1 rounded-full ${
                                          a.status === "done"
                                            ? "bg-emerald-400"
                                            : a.status === "error"
                                              ? "bg-red-400"
                                              : a.status === "running"
                                                ? "animate-pulse bg-amber-400"
                                                : "bg-zinc-400"
                                        }`}
                                      />
                                      <span className="font-mono">{a.tool}</span>
                                      <span>{a.status}</span>
                                    </div>
                                  ))}
                                </div>
                              )}
                              <div
                                className={`${replyBox ? "min-h-0 flex-1 overflow-y-auto" : "max-h-40 overflow-y-auto"} break-words text-[11.5px] leading-5 text-[var(--text-secondary)]`}
                              >
                                {pending ? <span className="agent-shimmer-text">Waiting for the agent…</span> : lastText ? <Markdown content={lastText} /> : "Working…"}
                              </div>
                              <div
                                aria-label="Resize reply panel"
                                title="Drag to resize (double-click header resets)"
                                onPointerDown={(e) => {
                                  e.stopPropagation();
                                  startReplyDrag("resize")(e);
                                }}
                                className="absolute -bottom-1 -right-1 h-5 w-5 cursor-nwse-resize touch-none"
                              >
                                <span className="absolute bottom-1 right-1 h-2.5 w-2.5 border-b-2 border-r-2 border-white/40" />
                              </div>
                            </div>
                          );
                        })()}
                      <div className="mb-1.5 flex items-center gap-1.5 px-1">
                  {activeEditorPath ? (
                    <span
                      title={t("agent.activeFileContext")}
                      className="inline-flex items-center gap-1.5 rounded bg-black px-2 py-0.5 text-[11px] text-[var(--text-secondary)]"
                    >
                      <span className="h-1 w-1 rounded-full bg-(--text-muted)" />
                      {activeEditorPath.split(/[\\/]/).pop()}
                    </span>
                  ) : (
                    <span className="text-[11px] text-[var(--text-faint)]">
                      {t("app.noFileAttached")}
                    </span>
                  )}
                  <div
                    className="ml-auto flex shrink-0 items-center"
                    title={t("app.toolAllowanceTitle")}
                  >
                    <PermissionMenu
                      toolAllowance={settings.toolAllowance}
                      autoApproveTools={settings.autoApproveTools}
                      onChange={(next) => handleSaveSettings({ ...settings, ...next })}
                      onOpenSettings={() => {
                        setSettingsSection("agent");
                        setSettingsOpen(true);
                      }}
                    />
                  </div>
                </div>
                {queuedMessages.length > 0 && (
                  <div className="mb-1.5 flex flex-col gap-1 px-1">
                    {queuedMessages.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center gap-2 rounded-lg border border-(--border) bg-(--fill-1) px-2.5 py-1 text-[11px] text-[var(--text-secondary)]"
                      >
                        <span className="shrink-0 rounded bg-(--fill-2) px-1.5 py-0.5 text-[9.5px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
                          {t("app.queued")}
                        </span>
                        <span className="min-w-0 flex-1 truncate" title={item.text}>
                          {item.text}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setQueuedMessages((prev) => prev.filter((q) => q.id !== item.id))
                          }
                          title={t("app.queuedRemove")}
                          aria-label={t("app.queuedRemove")}
                          className="shrink-0 rounded p-0.5 text-[var(--text-faint)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
                        >
                          ✕
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <BorderBeam size = "line" className="overflow-visible!">
                      <AIComposer
                  prefill={message}
                  onPrefillConsumed={() => setMessage("")}
                  onEffortChange={(effort) => {
                    effortTokensRef.current = outputTokensForEffort(effort);
                  }}
                  busy={isLoading}
                  onSend={(text, detail) => {
                    void (async () => {
                      // Attachment contents are sent to the model as hidden
                      // context; the chat bubble renders the files/folders as
                      // chips, so a large file never turns the message into a
                      // wall of text.
                      const ctx = await buildAttachmentContext(detail.attachments);
                      void sendMessage(
                        expandCommand(text.trim()),
                        ctx,
                        detail.attachmentItems,
                      );
                    })();
                  }}
                  onAttach={(kind) => (kind === "folder" ? pickFolder() : pickFiles())}
                  onTranscribe={transcribeRecording}
                  onStop={stopChat}
                  placeholder={
                    mainView === "media"
                      ? "Ask the agent to edit this. It can see the editor (snapshot)…"
                      : settings.apiKey || !spec.needsAuth
                        ? t("app.placeholderWithKey")
                        : t("app.placeholderNoKey")
                  }
                  models={promptModels}
                  defaultModel={`${settings.provider}:${settings.model}`}
                  onModelChange={handlePromptModelChange}
                  defaultEffort={uiSettings.defaultEffort || "Medium"}
                  ctrlEnterToSend={uiSettings.enterToSend === false}
                  maxInputHeight={uiSettings.composerMaxHeight}
                  cardBackground={uiSettings.composerBackground}
                  voiceMode={voiceMode}
                  onToggleVoice={() => void toggleVoiceMode()}
                  slashCommands={SLASH_COMMANDS}
                  onMentionSearch={async (query) => {
                    if (!workspaceRoot) return [];
                    try {
                      const results = await invoke<string[]>("fs_search_files", {
                        path: workspaceRoot,
                        pattern: query,
                        content: false,
                      });
                      return results
                        .filter((entry) => !entry.startsWith("... truncated"))
                        .slice(0, 8)
                        .map((entry) => ({ label: entry, insert: `${entry} ` }));
                    } catch {
                      return [];
                    }
                  }}
                  className="w-full"
                />
                </BorderBeam>
                <div className="mt-1.5 flex items-center justify-between px-1 text-[10.5px] text-[var(--text-faint)]">
                  <span>{t("app.keyboardHint")}</span>
                  <span>{t("agent.verifyInfo")}</span>
                </div>
              </div>
            </div>
            )}
          </main>
        </div>
        
        {/* 
        Forgot to leave ts
        THis has been depercated 
        since the early versions since the IDE was scrapped 
        
        <BottomPanel
          // open={onOpenTerminal}
          tab={panelTab}
          onTab={setPanelTab}
          // onClose={() => setOpenTerminal(false)}
          root={workspaceRoot}
          onOpenFile={(p, line) => void openFileInEditor(p, line)}
          // terminalPrefs={{
          //   fontSize: uiSettings.terminalFontSize,
          //   scrollback: uiSettings.terminalScrollback,
          //   cursorBlink: uiSettings.terminalCursorBlink,
          // }} */}
        {/* <StatusBar
          historySidebarOpen={historySidebarOpen}
          onToggleHistorySidebar={() => setHistorySidebarOpen((v) => !v)}
          workspaceName={workspaceRoot?.split(/[\\/]/).filter(Boolean).pop() ?? null}
        /> */}
        <CommandPalette
          isOpen={commandPaletteOpen}
          onClose={() => setCommandPaletteOpen(false)}
          commands={[
            {
              id: "toggle-live-desktop",
              label: "Live desktop viewer",
              category: "View",
              action: () => void openDesktopWindow(),
            },
            {
              id: "open-ai-settings",
              label: t("app.aiSettings"),
              category: "Settings",
              shortcut: "Ctrl+B",
              action: () => {
                setInfoPanelOpen(false);
                setPrivacyPolicyOpen(false);
                setSettingsSection("ai");
                setSettingsOpen(true);
              },
            },
            {
              id: "toggle-history",
              label: t("app.toggleChatHistory"),
              category: "View",
              shortcut: "Ctrl+Shift+H",
              action: () => setHistorySidebarOpen((v) => !v),
            },
            {
              id: "open-information",
              label: t("app.aboutContact"),
              category: "Help",
              action: () => {
                setSettingsOpen(false);
                setInfoPanelOpen(true);
              },
            },
            {
              id: "open-privacy",
              label: t("app.privacyPolicy"),
              category: "Help",
              action: () => {
                setSettingsOpen(false);
                setPrivacyPolicyOpen(true);
              },
            },
            {
              id: "new-chat",
              label: t("app.newChat"),
              category: "Chat",
              action: newChat,
            },
            {
              id: "stop-stream",
              label: t("app.stopStreaming"),
              category: "Chat",
              shortcut: "Esc",
              action: isLoading ? stopChat : () => {},
            },
            // {
            //   id: "open-terminal",
            //   label: "Toggle Terminal",
            //   category: "View",
            //   shortcut: "Ctrl+`",
            //   action: () => setOpenTerminal((v) => !v),
            // },
            {
              id: "open-workspace",
              label: t("app.openWorkspaceFolder"),
              category: "View",
              shortcut: "Ctrl+Shift+O",
              action: () => openWorkspaceRef.current(),
            },

            {
              id: "open-settings",
              label: t("app.openSettings"),
              category: "Settings",
              shortcut: "Ctrl+,",
              action: () => {
                setInfoPanelOpen(false);
                setPrivacyPolicyOpen(false);
                setSettingsOpen(true);
              },
            },
          ]}
        />
      </div>
  );
}
