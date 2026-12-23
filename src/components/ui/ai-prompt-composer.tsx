/*
 * AI prompt composer with model selector.
 *
 * Source: 21st.dev — @themeocean
 *   https://21st.dev/@themeocean/components/ai-prompt-composer-with-model-selector
 * License: MIT
 *
 * Adapted for Struct*/

import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useReducedMotion } from "motion/react";
import BrandMark from "../../../components/BrandMark";
import { brandForAgent } from "../../agentBrand";
import type { ProviderId } from "../../types";
import { useTranslation } from "../../i18n";


export interface ComposerModel {
  /** Host key, for Struct this is `providerId:modelId`. */
  key: string;
  name: string;
  /** Short provider label shown at the right of the row. */
  tag?: string;
}

export type AttachmentKind = "file" | "folder";

export interface ComposerAttachment {
  /** Absolute path, used for reading the contents. */
  path: string;
  /** Display name (basename). */
  name: string;
  kind: AttachmentKind;
}

export interface ComposerSendDetail {
  /** Absolute paths, for the host's attachment reader. */
  attachments: string[];
  /** Same attachments with display metadata, for rendering sent chips. */
  attachmentItems: ComposerAttachment[];
  model?: ComposerModel;
  effort?: string;
  mode?: string;
}

export interface SlashCommand {
  name: string
  description?: string
}

export interface MentionItem {
  label: string
  insert: string
}

type Completion = {
  kind: "slash" | "mention"
  query: string
  start: number
  end: number
}

export type AttachResult =
  | string
  | string[]
  | void
  | Promise<string | string[] | void>;

export interface AIComposerProps {
  /** Controlled draft. Omit to let the composer own its text (recommended:
   *  avoids re-rendering the host app on every keystroke). */
  value?: string;
  onValueChange?: (value: string) => void;
  /** One-shot text injected by the host (e.g. a suggestion card). */
  prefill?: string;
  /** Called after `prefill` has been applied so the host can clear it. */
  onPrefillConsumed?: () => void;
  placeholder?: string;
  disabled?: boolean;
  busy?: boolean;
  /** Modes shown in the mode menu. Defaults to Plan / Ask / Build. */
  modes?: string[];
  defaultMode?: string;
  models?: ComposerModel[];
  defaultModel?: string;
  onModelChange?: (key: string) => void;
  efforts?: string[];
  defaultEffort?: string;
  onEffortChange?: (effort: string) => void;
  /** When true, Ctrl/Cmd+Enter sends and plain Enter inserts a newline. */
  ctrlEnterToSend?: boolean;
  /** Max textarea height in px before it starts scrolling. */
  maxInputHeight?: number;
  /** Card background (hex). Omit for the theme default. */
  cardBackground?: string | null;
  /** Continuous voice conversation is active (host-managed). */
  voiceMode?: boolean;
  /** Render the continuous-voice toggle when provided. */
  onToggleVoice?: () => void;
  /** Slash commands offered while the draft starts with "/". */
  slashCommands?: SlashCommand[];
  /** Workspace search for "@" mentions. */
  onMentionSearch?: (query: string) => Promise<MentionItem[]>;
  onSend?: (text: string, detail: ComposerSendDetail) => void;
  onStop?: () => void;
  /** `kind` is "files" or "folder". Return the chosen paths to attach them. */
  onAttach?: (kind?: "files" | "folder") => AttachResult;
  /** Optional host dictation. When omitted the composer records audio and
   *  hands it to `onTranscribe`, or falls back to the browser's SpeechRecognition. */
  onDictate?: () => string | void | Promise<string | void>;
  /** Record a clip and return its transcription. When provided, the mic uses
   *  MediaRecorder and this callback instead of the browser speech engine. */
  onTranscribe?: (audio: Blob) => Promise<string>;
  className?: string;
}

type Spark = {
  x: number;
  y: number;
  r: number;
  vy: number;
  sway: number;
  phase: number;
  life: number;
  span: number;
};

const DEFAULT_MODES = ["Plan", "Ask", "Build"];
const DEFAULT_EFFORTS = ["Low", "Medium", "High", "Extra", "Max"];
const FAV_KEY = "struct_composer_fav_models";
const LINE = 24;
const MAX_INPUT_HEIGHT = 160;

const providerOf = (key: string): ProviderId =>
  key.split(":")[0] as ProviderId;
const modelOf = (key: string) => key.split(":").slice(1).join(":");
const baseName = (file: string) => file.split(/[\\/]/).filter(Boolean).pop() || file;
const formatSeconds = (s: number) =>
  `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/* Web Speech API (typed locally — lib.dom lacks SpeechRecognition)    */

type SpeechAlternative = { transcript: string };
type SpeechResult = { isFinal: boolean; 0: SpeechAlternative };
type SpeechResultEvent = { resultIndex: number; results: ArrayLike<SpeechResult> };
type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
};
type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function speechCtor(): SpeechRecognitionCtor | undefined {
  if (typeof window === "undefined") return undefined;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

/* Audio recording → 16 kHz mono WAV                                    */

/** Hard cap so a forgotten mic can't upload an hour of audio. */
const MAX_RECORD_MS = 2 * 60 * 1000;
const WAV_SAMPLE_RATE = 16_000;

/** First recording MIME type the platform supports. */
function pickRecorderMime(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/ogg;codecs=opus",
    "audio/ogg",
    "audio/mp4",
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type));
}

/** Encode mono float samples as a 16-bit PCM WAV blob. */
function encodeWav(samples: Float32Array, sampleRate: number): Blob {
  const bytesPerSample = 2;
  const buffer = new ArrayBuffer(44 + samples.length * bytesPerSample);
  const view = new DataView(buffer);
  const write = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i += 1) {
      view.setUint8(offset + i, value.charCodeAt(i));
    }
  };
  write(0, "RIFF");
  view.setUint32(4, 36 + samples.length * bytesPerSample, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * bytesPerSample, true);
  view.setUint16(32, bytesPerSample, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, samples.length * bytesPerSample, true);
  let offset = 44;
  for (let i = 0; i < samples.length; i += 1) {
    const sample = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
    offset += 2;
  }
  return new Blob([buffer], { type: "audio/wav" });
}

/** Decode whatever MediaRecorder produced and resample it to 16 kHz mono WAV. */
async function blobToWav(blob: Blob): Promise<Blob> {
  const AudioCtor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtor) throw new Error("This build can't decode recorded audio.");
  const context = new AudioCtor();
  try {
    const decoded = await context.decodeAudioData(await blob.arrayBuffer());
    const seconds = decoded.duration;
    if (!Number.isFinite(seconds) || seconds <= 0) {
      throw new Error("The recording was empty.");
    }
    const frames = Math.max(1, Math.ceil(seconds * WAV_SAMPLE_RATE));
    const offline = new OfflineAudioContext(1, frames, WAV_SAMPLE_RATE);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start(0);
    const rendered = await offline.startRendering();
    return encodeWav(rendered.getChannelData(0), WAV_SAMPLE_RATE);
  } finally {
    void context.close();
  }
}

/** RMS level of a decoded WAV (0..1); used to reject silent recordings. */
async function wavLevel(blob: Blob): Promise<number> {
  const AudioCtor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtor) return 1;
  const context = new AudioCtor();
  try {
    const decoded = await context.decodeAudioData(await blob.arrayBuffer());
    const data = decoded.getChannelData(0);
    let sum = 0;
    for (let i = 0; i < data.length; i += 1) sum += data[i] * data[i];
    return Math.sqrt(sum / Math.max(1, data.length));
  } catch {
    return 1;
  } finally {
    void context.close();
  }
}

/* Icons                                                               */

function CheckmarkIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 16 16"
      fill="none"
      className="shrink-0"
      style={{ color: "var(--aic-ink)" }}
      aria-hidden="true"
    >
      <path
        d="M3.2 8.5L6.5 11.8L13 4.5"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function FileIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M9.5 2H4.5C3.67 2 3 2.67 3 3.5V12.5C3 13.33 3.67 14 4.5 14H11.5C12.33 14 13 13.33 13 12.5V5.5L9.5 2Z"
        stroke="currentColor"
        strokeWidth="1.4"
      />
    </svg>
  );
}

function FolderIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M2.5 4.5C2.5 3.67 3.17 3 4 3H6.2L7.6 4.7H12C12.83 4.7 13.5 5.37 13.5 6.2V11.5C13.5 12.33 12.83 13 12 13H4C3.17 13 2.5 12.33 2.5 11.5V4.5Z"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/*  */
/* Component                                                           */

export default function AIComposer({
  value,
  onValueChange,
  prefill,
  onPrefillConsumed,
  placeholder,
  disabled = false,
  busy = false,
  modes = DEFAULT_MODES,
  defaultMode = "Build",
  models = [],
  defaultModel = "",
  onModelChange,
  efforts = DEFAULT_EFFORTS,
  defaultEffort = "",
  onEffortChange,
  onSend,
  onStop,
  ctrlEnterToSend = false,
  maxInputHeight = MAX_INPUT_HEIGHT,
  cardBackground,
  voiceMode = false,
  onToggleVoice,
  slashCommands = [],
  onMentionSearch,
  onAttach,
  onDictate,
  onTranscribe,
  className = "",
}: AIComposerProps) {
  const reduce = !!useReducedMotion();
  const { t } = useTranslation();

  const isControlled = value !== undefined;
  const [internalDraft, setInternalDraft] = useState("");
  const [completion, setCompletion] = useState<Completion | null>(null);
  const [completionIndex, setCompletionIndex] = useState(0);
  const [mentionResults, setMentionResults] = useState<MentionItem[]>([]);
  const draft = isControlled ? value : internalDraft;
  const setDraft = useCallback(
    (next: string) => {
      if (!isControlled) setInternalDraft(next);
      onValueChange?.(next);
    },
    [isControlled, onValueChange],
  );

  // Host-driven one-shot prefill (suggestion cards). Consumed immediately so
  // ordinary typing never flows back through the host.
  useEffect(() => {
    if (!prefill) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot text from the host
    setDraft(prefill);
    onPrefillConsumed?.();
  }, [prefill, onPrefillConsumed, setDraft]);

  // Debounced workspace search for @ mentions.
  useEffect(() => {
    if (completion?.kind !== "mention" || !onMentionSearch) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clear stale mention results
      setMentionResults([]);
      return;
    }
    let alive = true;
    const timer = window.setTimeout(() => {
      void onMentionSearch(completion.query)
        .then((items) => {
          if (alive) setMentionResults(items);
        })
        .catch(() => {
          if (alive) setMentionResults([]);
        });
    }, 150);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [completion, onMentionSearch]);

  const [attachments, setAttachments] = useState<ComposerAttachment[]>([]);
  const [mode, setMode] = useState(defaultMode);
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);

  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [searchRevealed, setSearchRevealed] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterTab, setFilterTab] = useState<"fav" | "all">("all");
  const [pickedKey, setPickedKey] = useState(defaultModel);
  const [hoveredModelId, setHoveredModelId] = useState<string | null>(null);
  const [pointerReady, setPointerReady] = useState(false);

  const [globalEffort, setGlobalEffort] = useState(() => {
    const index = efforts.indexOf(defaultEffort);
    return efforts[index >= 0 ? index : Math.max(0, Math.floor((efforts.length - 1) / 2))] ?? "";
  });
  // Keep the composer's selected effort in sync with the default-effort
  // preference when it changes in Settings.
  useEffect(() => {
    if (!defaultEffort) return;
    const index = efforts.indexOf(defaultEffort);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- keep the composer in sync with the saved default
    if (index >= 0) setGlobalEffort(efforts[index]);
  }, [defaultEffort, efforts]);
  const [effortByModel, setEffortByModel] = useState<Record<string, string>>({});

  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [pressed, setPressed] = useState(false);

  const [favourites, setFavourites] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem(FAV_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return new Set(parsed.filter((k): k is string => typeof k === "string"));
        }
      }
    } catch {
      // Storage can be unavailable in sandboxed frames.
    }
    return new Set();
  });

  const rootRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const sparkRef = useRef<HTMLCanvasElement | null>(null);
  const typing = useRef({ energy: 0, strokes: 0 });
  const armSparksRef = useRef<null | (() => void)>(null);
  const hideEffortTimerRef = useRef<number | null>(null);
  const isHoveringRowRef = useRef(false);
  const isHoveringEffortRef = useRef(false);
  const dictation = useRef(0);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const speechBaseRef = useRef("");
  const speechFinalRef = useRef("");
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const stopTimerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(FAV_KEY, JSON.stringify([...favourites]));
    } catch {
      // Ignore storage errors.
    }
  }, [favourites]);

  const flashNotice = useCallback((message: string) => {
    setVoiceNotice(message);
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => {
      setVoiceNotice(null);
      noticeTimerRef.current = null;
    }, 5200);
  }, []);

  /* Tick the little recording timer while the mic is live. */
  useEffect(() => {
    if (!listening) return;
    const id = window.setInterval(() => setRecordingSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [listening]);

  /* Tear down recording, speech recognition and the notice timer on unmount. */
  useEffect(
    () => () => {
      recognitionRef.current?.abort();
      recognitionRef.current = null;
      if (stopTimerRef.current !== null) window.clearTimeout(stopTimerRef.current);
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
      const recorder = recorderRef.current;
      recorderRef.current = null;
      if (recorder) {
        recorder.onstop = null;
        if (recorder.state !== "inactive") {
          try {
            recorder.stop();
          } catch {
            // Already stopped.
          }
        }
      }
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    },
    [],
  );

  const activeModel = useMemo(() => {
    const picked = models.find((m) => m.key === pickedKey);
    if (picked) return picked;
    const fallback = models.find((m) => m.key === defaultModel);
    return fallback ?? models[0];
  }, [models, pickedKey, defaultModel]);

  const activeKey = activeModel?.key ?? "";
  const activeEffort = effortByModel[activeKey] ?? globalEffort;
  const maxed = efforts.length > 1 && activeEffort === efforts[efforts.length - 1];
  const levelOf = (key: string) => effortByModel[key] ?? globalEffort;

  const orderedModes = useMemo(() => {
    const inactive = modes.filter((m) => m !== mode);
    return [...inactive, mode];
  }, [modes, mode]);

  const favCount = useMemo(
    () => models.filter((m) => favourites.has(m.key)).length,
    [models, favourites],
  );

  const visibleModels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return models.filter((m) => {
      const matchesTab = filterTab === "fav" ? favourites.has(m.key) : true;
      const matchesSearch =
        !q ||
        m.name.toLowerCase().includes(q) ||
        (m.tag ?? "").toLowerCase().includes(q);
      return matchesTab && matchesSearch;
    });
  }, [models, filterTab, favourites, searchQuery]);

  const hoveredModel = useMemo(
    () => (hoveredModelId ? models.find((m) => m.key === hoveredModelId) ?? null : null),
    [models, hoveredModelId],
  );

  const effortBottomOffsetPx = useMemo(() => {
    if (!hoveredModelId) return 0;
    const index = visibleModels.findIndex((m) => m.key === hoveredModelId);
    if (index < 0) return 0;
    const rowsFromBottom = visibleModels.length - 1 - index;
    return rowsFromBottom <= 1 ? 0 : Math.min(96, (rowsFromBottom - 1) * 24);
  }, [visibleModels, hoveredModelId]);

  const isEffortMenuVisible =
    modelMenuOpen && searchQuery.trim().length === 0 && hoveredModel !== null;

  const canSend = !disabled && (draft.trim().length > 0 || attachments.length > 0);

  const closeMenus = useCallback(() => {
    setModeMenuOpen(false);
    setAttachMenuOpen(false);
    setModelMenuOpen(false);
    setHoveredModelId(null);
  }, []);

  /* Close menus when clicking anywhere outside the composer. */
  useEffect(() => {
    if (!modeMenuOpen && !attachMenuOpen && !modelMenuOpen) return;
    const onDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) closeMenus();
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [modeMenuOpen, attachMenuOpen, modelMenuOpen, closeMenus]);

  /* Grow the textarea with its content, up to a cap. */
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(Math.max(el.scrollHeight, LINE), maxInputHeight)}px`;
    el.style.overflowY = el.scrollHeight > maxInputHeight ? "auto" : "hidden";
  }, [draft, maxInputHeight]);

  /* Sparkle particles: same effect as `PromptBar`, gated to max effort. */
  useEffect(() => {
    const canvas = sparkRef.current;
    if (!maxed || reduce || !canvas) return undefined;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    typing.current.strokes = 0;
    let raf = 0;
    let last = performance.now();
    let w = 0;
    let h = 0;
    let due = 0;
    let speed = 1;
    let pulse = 0;
    const parts: Spark[] = [];
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = rect.width;
      h = rect.height;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const spawn = (burst: boolean) => {
      parts.push({
        x: Math.random() * w,
        y: burst ? h * (0.2 + Math.random() * 0.8) : h + 3,
        r: 0.9 + Math.random() * 1.1,
        vy: -(7 + Math.random() * 9),
        sway: (Math.random() - 0.5) * 10,
        phase: Math.random() * Math.PI * 2,
        life: burst ? Math.random() * 1.2 : 0,
        span: 2.4 + Math.random() * 2.4,
      });
    };
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const typed = typing.current;
      typed.energy *= Math.exp(-dt / 0.8);
      pulse *= Math.exp(-dt / 0.16);
      if (typed.strokes > 0) {
        typed.strokes = 0;
        pulse = 1;
      }
      const energy = typed.energy * 3;
      speed += (1 + energy * 6 - speed) * (1 - Math.exp(-dt / 0.15));
      due += dt;
      while (due > 0.14) {
        due -= 0.14;
        if (parts.length < 30) spawn(false);
      }
      const busyFrame = energy > 0.02 || pulse > 0.02 || parts.length > 0;
      if (!busyFrame) {
        raf = 0;
        return;
      }
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = "#91ff01";
      ctx.shadowBlur = 0;
      for (let i = parts.length - 1; i >= 0; i -= 1) {
        const p = parts[i];
        p.life += dt;
        if (p.life > p.span) {
          parts.splice(i, 1);
          continue;
        }
        const k = p.life / p.span;
        const twinkle = 0.7 + 0.3 * Math.sin((now / 160) * (1 + energy) + p.phase);
        p.y += p.vy * dt * speed;
        if (p.y < -4) {
          p.y = h + 3;
          p.x = Math.random() * w;
        }
        const edge = Math.min(1, Math.max(0, p.y / 14), Math.max(0, (h - p.y) / 14));
        ctx.globalAlpha =
          Math.min(1, Math.sin(k * Math.PI) * (0.9 + energy * 0.25) * twinkle) * edge;
        ctx.beginPath();
        ctx.arc(
          p.x + Math.sin((now / 900) * (1 + energy * 0.8) + p.phase) * p.sway,
          p.y,
          p.r * twinkle * (1 + energy * 0.35),
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
      raf = requestAnimationFrame(tick);
    };
    const kick = () => {
      if (raf === 0) {
        last = performance.now();
        raf = requestAnimationFrame(tick);
      }
    };
    armSparksRef.current = kick;
    resize();
    for (let i = 0; i < 26; i += 1) spawn(true);
    const ro = new ResizeObserver(() => {
      resize();
      kick();
    });
    ro.observe(canvas);
    raf = requestAnimationFrame(tick);
    return () => {
      armSparksRef.current = null;
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      ctx.clearRect(0, 0, w, h);
    };
  }, [maxed, reduce]);


  const clearHideEffortTimeout = useCallback(() => {
    if (hideEffortTimerRef.current !== null) {
      window.clearTimeout(hideEffortTimerRef.current);
      hideEffortTimerRef.current = null;
    }
  }, []);

  const scheduleHideEffortSubmenu = useCallback(() => {
    clearHideEffortTimeout();
    hideEffortTimerRef.current = window.setTimeout(() => {
      if (!isHoveringEffortRef.current && !isHoveringRowRef.current) {
        setHoveredModelId(null);
      }
    }, 60);
  }, [clearHideEffortTimeout]);

  const toggleFavourite = (event: React.MouseEvent, key: string) => {
    event.stopPropagation();
    setFavourites((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const selectModel = (event: React.MouseEvent, key: string) => {
    event.stopPropagation();
    setPickedKey(key);
    const level = levelOf(key);
    setGlobalEffort(level);
    onModelChange?.(key);
    onEffortChange?.(level);
    setModelMenuOpen(false);
    setHoveredModelId(null);
    inputRef.current?.focus({ preventScroll: true });
  };

  const selectEffort = (event: React.MouseEvent, key: string, effort: string) => {
    event.stopPropagation();
    setEffortByModel((prev) => ({ ...prev, [key]: effort }));
    if (key === activeKey) {
      setGlobalEffort(effort);
      onEffortChange?.(effort);
    }
  };

  const openModelMenu = () => {
    setModeMenuOpen(false);
    setAttachMenuOpen(false);
    const next = !modelMenuOpen;
    setModelMenuOpen(next);
    if (next) {
      setFilterTab("all");
      setHoveredModelId(null);
      setPointerReady(false);
      setSearchRevealed(false);
      setSearchQuery("");
      window.setTimeout(() => setSearchRevealed(true), 160);
    }
  };

  const runAttach = (kind: "files" | "folder") => {
    setAttachMenuOpen(false);
    Promise.resolve(onAttach?.(kind)).then((files) => {
      if (!files) return;
      const paths = Array.isArray(files) ? files : [files];
      setAttachments((prev) => [
        ...prev,
        ...paths.map((path) => ({
          path,
          name: baseName(path),
          kind: (kind === "folder" ? "folder" : "file") as AttachmentKind,
        })),
      ]);
    });
    inputRef.current?.focus({ preventScroll: true });
  };

  const startBrowserDictation = () => {
    const Ctor = speechCtor();
    if (!Ctor) {
      flashNotice("Voice input isn't supported in this build.");
      return;
    }
    try {
      const recognition = new Ctor();
      recognition.lang = navigator.language || "en-US";
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.onresult = (event) => {
        let interim = "";
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i];
          const text = result?.[0]?.transcript ?? "";
          if (result.isFinal) speechFinalRef.current += text;
          else interim += text;
        }
        const next = [
          speechBaseRef.current,
          speechFinalRef.current.trim(),
          interim.trim(),
        ]
          .filter(Boolean)
          .join(" ");
        setDraft(next);
      };
      recognition.onerror = (event) => {
        const code = event.error ?? "";
        if (code === "not-allowed" || code === "service-not-allowed") {
          flashNotice("Microphone permission was blocked.");
        } else if (code === "network") {
          flashNotice("The speech service is unavailable in this build.");
        } else if (code !== "aborted" && code !== "no-speech") {
          flashNotice("Voice input failed — try again.");
        }
        recognitionRef.current = null;
        setListening(false);
        setRecordingSeconds(0);
      };
      recognition.onend = () => {
        recognitionRef.current = null;
        setListening(false);
        setRecordingSeconds(0);
        inputRef.current?.focus({ preventScroll: true });
      };
      speechBaseRef.current = draft.trim();
      speechFinalRef.current = "";
      recognitionRef.current = recognition;
      recognition.start();
      setRecordingSeconds(0);
      setListening(true);
    } catch {
      flashNotice("Could not start the microphone.");
    }
  };

  /** Stop the live MediaRecorder, if any. */
  const stopRecording = () => {
    if (stopTimerRef.current !== null) {
      window.clearTimeout(stopTimerRef.current);
      stopTimerRef.current = null;
    }
    const recorder = recorderRef.current;
    if (!recorder) return;
    recorderRef.current = null;
    setListening(false);
    if (recorder.state !== "inactive") {
      try {
        recorder.stop();
      } catch {
        // Recorder already stopped.
      }
    }
  };

  /** Decode a finished recording and hand it to the host for transcription. */
  const finishRecording = async (mimeType: string) => {
    setListening(false);
    const stream = streamRef.current;
    streamRef.current = null;
    stream?.getTracks().forEach((track) => track.stop());
    const chunks = chunksRef.current;
    chunksRef.current = [];
    if (!chunks.length) {
      setRecordingSeconds(0);
      return;
    }
    setTranscribing(true);
    try {
      // MediaRecorder gives us Opus (usually WebM); speech APIs want PCM WAV.
      const wav = await blobToWav(new Blob(chunks, { type: mimeType }));
      const level = await wavLevel(wav);
      // Whisper-family models hallucinate "Thank you." on silence, so check
      // the recording actually contains speech energy first.
      if (level < 0.003) {
        flashNotice(`No speech detected (level ${level.toFixed(4)}). Check which microphone the system is using.`);
        return;
      }
      const text = (await onTranscribe?.(wav))?.trim();
      if (text && !(/^(thank you|thanks for watching|bye|you|music)\.?$/i.test(text) && level < 0.01)) {
        const base = speechBaseRef.current;
        setDraft(base ? `${base} ${text}` : text);
      } else {
        flashNotice("I couldn't hear any speech in that recording.");
      }
    } catch (error) {
      flashNotice(
        error instanceof Error && error.message
          ? error.message
          : "Voice input failed — try again.",
      );
    } finally {
      setTranscribing(false);
      setRecordingSeconds(0);
      inputRef.current?.focus({ preventScroll: true });
    }
  };

  /** Record with MediaRecorder (used whenever the host supplies `onTranscribe`). */
  const startRecording = async () => {
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      flashNotice("Microphone recording isn't supported in this build.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      });
      streamRef.current = stream;
      const mimeType = pickRecorderMime();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      chunksRef.current = [];
      speechBaseRef.current = draft.trim();
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        void finishRecording(recorder.mimeType || mimeType || "audio/webm");
      };
      recorder.start(250);
      recorderRef.current = recorder;
      setRecordingSeconds(0);
      setListening(true);
      setVoiceNotice(null);
      stopTimerRef.current = window.setTimeout(() => stopRecording(), MAX_RECORD_MS);
      inputRef.current?.focus({ preventScroll: true });
    } catch (error) {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      const name = (error as { name?: string } | null)?.name;
      if (name === "NotAllowedError" || name === "SecurityError") {
        flashNotice("Microphone permission was blocked.");
      } else if (name === "NotFoundError") {
        flashNotice("No microphone was found.");
      } else {
        flashNotice("Could not start the microphone.");
      }
    }
  };

  const toggleDictate = () => {
    if (transcribing) return;
    if (listening) {
      stopRecording();
      return;
    }
    setVoiceNotice(null);
    if (onTranscribe) {
      void startRecording();
      return;
    }
    if (onDictate) {
      const seq = ++dictation.current;
      setRecordingSeconds(0);
      setListening(true);
      Promise.resolve(onDictate()).then(
        (text) => {
          if (seq !== dictation.current) return;
          setListening(false);
          if (text) setDraft(draft.trim() ? `${draft.trimEnd()} ${text}` : text);
          inputRef.current?.focus({ preventScroll: true });
        },
        () => {
          if (seq !== dictation.current) return;
          setListening(false);
          flashNotice("Voice input failed — try again.");
        },
      );
      return;
    }
    startBrowserDictation();
  };

  /** Hand the current draft to the host (send, or queue while busy). */
  const submitDraft = () => {
    if (!canSend) return;
    onSend?.(draft.trim(), {
      attachments: attachments.map((item) => item.path),
      attachmentItems: attachments,
      model: activeModel,
      effort: activeEffort,
      mode,
    });
    setDraft("");
    setCompletion(null);
    setAttachments([]);
    closeMenus();
    inputRef.current?.focus({ preventScroll: true });
  };

  const send = () => {
    // The submit button doubles as Stop while the agent is busy.
    if (busy) {
      onStop?.();
      return;
    }
    submitDraft();
  };

  const completionItems: MentionItem[] =
    completion?.kind === "slash"
      ? slashCommands
          .filter((command) =>
            command.name.toLowerCase().startsWith(completion.query.toLowerCase()),
          )
          .map((command) => ({ label: `/${command.name}`, insert: `/${command.name} ` }))
      : completion?.kind === "mention"
        ? mentionResults
        : [];

  /** Detect an unfinished "/command" or "@mention" before the caret. */
  const detectCompletion = (value: string, caret: number): Completion | null => {
    const before = value.slice(0, caret);
    if (slashCommands.length > 0) {
      const slash = /^\/([\w-]*)$/.exec(before);
      if (slash) return { kind: "slash", query: slash[1], start: 0, end: caret };
    }
    if (onMentionSearch) {
      const mention = /(^|\s)@([^\s@]*)$/.exec(before);
      if (mention) {
        return {
          kind: "mention",
          query: mention[2],
          start: caret - mention[2].length - 1,
          end: caret,
        };
      }
    }
    return null;
  };

  const applyCompletion = (item: MentionItem) => {
    if (!completion) return;
    const next = draft.slice(0, completion.start) + item.insert + draft.slice(completion.end);
    setDraft(next);
    setCompletion(null);
    requestAnimationFrame(() => {
      const element = inputRef.current;
      if (!element) return;
      element.focus();
      const position = completion.start + item.insert.length;
      element.setSelectionRange(position, position);
    });
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (completionItems.length > 0) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setCompletionIndex((index) => (index + 1) % completionItems.length);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setCompletionIndex(
          (index) => (index - 1 + completionItems.length) % completionItems.length,
        );
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setCompletion(null);
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        applyCompletion(completionItems[completionIndex] ?? completionItems[0]);
        return;
      }
    }
    if (event.key === "Escape" && (modeMenuOpen || attachMenuOpen || modelMenuOpen)) {
      event.preventDefault();
      closeMenus();
      return;
    }
    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      const withMod = event.ctrlKey || event.metaKey;
      const shouldSend = ctrlEnterToSend
        ? withMod
        : !event.shiftKey && !withMod;
      if (shouldSend) {
        event.preventDefault();
        // While the agent runs, Enter queues the draft; only the Stop button
        // interrupts it.
        if (busy) submitDraft();
        else send();
      }
    }
  };

  return (
    <div
      ref={rootRef}
      className={`aic-root relative w-full select-none text-[12px] ${className}`}
      data-max={maxed ? "" : undefined}
      style={
        {
          color: "var(--aic-ink)",
          fontFamily: "inherit",
          fontFeatureSettings: "'cv02', 'cv03', 'cv04', 'cv11'",
          ...(cardBackground
            ? { "--aic-card": cardBackground, ...cardColorVars(cardBackground) }
            : {}),
        } as React.CSSProperties
      }
    >
      <style>{STYLE}</style>

      {attachments.length > 0 && (
        <div className="mb-1.5 flex flex-wrap gap-1.5">
          {attachments.map((item, index) => (
            <span
              key={`${item.path}-${index}`}
              className="aic-chip"
              title={item.path}
            >
              {item.kind === "folder" ? <FolderIcon /> : <FileIcon />}
              <span className="max-w-[180px] truncate">{item.name}</span>
              <button
                type="button"
                className="aic-chip-x"
                aria-label={t("promptBar.removeFile", { file: item.name })}
                onClick={() =>
                  setAttachments((prev) => prev.filter((_, i) => i !== index))
                }
              >
                ✕
              </button>
            </span>
          ))}
        </div>
      )}

      <section className="aic-composer-card">
        <canvas
          ref={sparkRef}
          className="pointer-events-none absolute inset-0 -z-10 h-full w-full rounded-[inherit]"
          aria-hidden="true"
        />

        {completionItems.length > 0 && (
          <div className="absolute bottom-[calc(100%+6px)] left-0 right-0 z-40 overflow-hidden rounded-xl  bg-(--aic-popover) p-1 shadow-xl">
            {completionItems.slice(0, 8).map((item, index) => (
              <button
                key={`${item.label}-${index}`}
                type="button"
                onMouseDown={(event) => {
                  event.preventDefault();
                  applyCompletion(item);
                }}
                onMouseEnter={() => setCompletionIndex(index)}
                className={`flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-[12px] transition-colors ${
                  index === completionIndex
                    ? "bg-(--aic-menu-hover) text-(--aic-ink)"
                    : "text-(--aic-ink-2)"
                }`}
              >
                <span className="truncate">{item.label}</span>
              </button>
            ))}
          </div>
        )}

        <textarea
          ref={inputRef}
          rows={1}
          value={draft}
          disabled={disabled}
          placeholder={
            listening
              ? t("promptBar.listening")
              : busy
                ? t("promptBar.queueHint")
                : placeholder || t("promptBar.placeholder")
          }
          aria-label="Prompt"
          className="aic-prompt-input"
          onChange={(event) => {
            const value = event.target.value;
            const caret = event.target.selectionStart ?? value.length;
            setDraft(value);
            setCompletion(detectCompletion(value, caret));
            setCompletionIndex(0);
            typing.current.energy = Math.min(1.6, typing.current.energy + 0.22);
            typing.current.strokes = Math.min(4, typing.current.strokes + 1);
            armSparksRef.current?.();
            closeMenus();
          }}
          onKeyDown={onKeyDown}
        />

        <div className="relative flex flex-wrap items-center justify-between gap-2">
          {/* Left controls */}
          <div className="flex min-w-0 items-center gap-2">
            {/* Add files */}
            <div className="relative">
              <button
                type="button"
                disabled={disabled || !onAttach}
                onClick={() => {
                  const next = !attachMenuOpen;
                  setModeMenuOpen(false);
                  setModelMenuOpen(false);
                  setHoveredModelId(null);
                  setAttachMenuOpen(next);
                }}
                className={`aic-pill-control aic-add-files-btn ${
                  attachMenuOpen ? "expanded" : ""
                }`}
                aria-label={t("promptBar.addFiles")}
                title={t("promptBar.addFiles")}
                aria-haspopup="true"
                aria-expanded={attachMenuOpen}
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 16 16"
                  fill="none"
                  className="shrink-0"
                  style={{ color: "var(--aic-icon)" }}
                  aria-hidden="true"
                >
                  <path
                    d="M8 2.5V13.5M2.5 8H13.5"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  />
                </svg>
                <span className="aic-add-files-label">Add Files</span>
              </button>

              <div
                role="menu"
                aria-label={t("promptBar.addFiles")}
                className={`aic-glass-popover ${
                  attachMenuOpen ? "aic-popover-visible" : "aic-popover-hidden"
                } absolute bottom-0 left-0 z-30 w-[188px] rounded-[16px] p-1.5`}
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => runAttach("files")}
                  className="aic-mode-menu-item w-full"
                >
                  <span>Photos &amp; files</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => runAttach("folder")}
                  className="aic-mode-menu-item w-full"
                >
                  <span>Folder</span>
                </button>
              </div>
            </div>

            {/* Mode */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  const next = !modeMenuOpen;
                  setAttachMenuOpen(false);
                  setModelMenuOpen(false);
                  setHoveredModelId(null);
                  setModeMenuOpen(next);
                }}
                className={`aic-pill-control aic-mode-btn ${
                  modeMenuOpen ? "menu-open" : ""
                }`}
                aria-haspopup="true"
                aria-expanded={modeMenuOpen}
              >
                <span>{mode}</span>
                <svg
                  width="13"
                  height="13"
                  viewBox="0 0 16 16"
                  fill="none"
                  className="mt-0.5"
                  style={{ color: "var(--aic-chevron)" }}
                  aria-hidden="true"
                >
                  <path
                    d="M4 6L8 10L12 6"
                    stroke="currentColor"
                    strokeWidth="1.65"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>

              <div
                role="menu"
                className={`aic-glass-popover ${
                  modeMenuOpen ? "aic-popover-visible" : "aic-popover-hidden"
                } absolute bottom-0 left-0 z-30 w-[148px] rounded-[18px] p-1.5`}
              >
                <div className="flex flex-col gap-0.5">
                  {orderedModes.map((option) => (
                    <button
                      key={option}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMode(option);
                        setModeMenuOpen(false);
                      }}
                      className="aic-mode-menu-item w-full"
                    >
                      <span>{option}</span>
                      {option === mode && <CheckmarkIcon />}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Model + effort */}
            <div className="relative inline-flex min-w-0 items-center">
              <button
                type="button"
                onClick={openModelMenu}
                className="aic-model-trigger-btn min-w-0"
                aria-haspopup="true"
                aria-expanded={modelMenuOpen}
                disabled={disabled || models.length === 0}
              >
                {activeModel && (
                  <>
                    <BrandMark
                      brand={brandForAgent(providerOf(activeModel.key), modelOf(activeModel.key))}
                      name={activeModel.tag || activeModel.name}
                      size={26}
                    />
                    <span className="flex min-w-0 items-baseline gap-1.5">
                      <span className="min-w-0 truncate font-medium">{activeModel.name}</span>
                      <span className="shrink-0 font-normal" style={{ color: "var(--aic-ink-2)" }}>
                        {activeEffort}
                      </span>
                    </span>
                  </>
                )}
                <svg
                  width="13"
                  height="13"
                  viewBox="0 0 16 16"
                  fill="none"
                  className="mt-0.5 shrink-0"
                  style={{ color: "var(--aic-ink-2)" }}
                  aria-hidden="true"
                >
                  <path
                    d="M4 6L8 10L12 6"
                    stroke="currentColor"
                    strokeWidth="1.65"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>

              {/* Model popover */}
              <div
                onClick={(event) => event.stopPropagation()}
                className={`aic-glass-popover ${
                  modelMenuOpen ? "aic-popover-visible" : "aic-popover-hidden"
                } absolute bottom-0 left-0 z-30 max-h-[min(380px,60vh)] w-[268px] max-w-[calc(100vw-16px)] overflow-y-auto rounded-[20px] p-2 max-sm:left-auto max-sm:right-0`}
              >
                <div
                  onMouseEnter={() => {
                    isHoveringRowRef.current = false;
                    setHoveredModelId(null);
                  }}
                  className={`aic-search-row-wrap ${
                    searchRevealed || searchQuery.length > 0 ? "revealed" : ""
                  }`}
                >
                  <div className="flex h-8 items-center gap-2 rounded-lg px-2.5">
                    <svg
                      width="15"
                      height="15"
                      viewBox="0 0 16 16"
                      fill="none"
                      className="shrink-0"
                      style={{ color: "var(--aic-ink-2)" }}
                      aria-hidden="true"
                    >
                      <circle cx="7.2" cy="7.2" r="4.8" stroke="currentColor" strokeWidth="1.5" />
                      <path
                        d="M10.8 10.8L13.8 13.8"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                      />
                    </svg>
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(event) => setSearchQuery(event.target.value)}
                      placeholder="Search models"
                      autoComplete="off"
                      className="w-full border-none bg-transparent text-[14.5px] font-normal tracking-[-0.011em] outline-none"
                      style={{ color: "var(--aic-ink)" }}
                    />
                  </div>
                </div>
                  {/*this is the model popover panels contents, especially the "FAV, "ALl" parts*/}
                <div
                  role="tablist"
                  aria-label="Filter models"
                  onMouseEnter={() => {
                    isHoveringRowRef.current = false;
                    setHoveredModelId(null);
                  }}
                  className="aic-model-filter-bar"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={filterTab === "fav"}
                    onClick={() => {
                      setFilterTab("fav");
                      setHoveredModelId(null);
                    }}
                    className={`aic-model-filter-pill ${filterTab === "fav" ? "active" : ""}`}
                  >
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 16 16"
                      fill={filterTab === "fav" ? "#FACC15" : "none"}
                      stroke={filterTab === "fav" ? "#FACC15" : "currentColor"}
                      strokeWidth="1.4"
                      strokeLinejoin="round"
                      className="shrink-0"
                      aria-hidden="true"
                    >
                      <path d="M8 1.6L9.95 5.55L14.3 6.18L11.15 9.25L11.89 13.58L8 11.53L4.11 13.58L4.85 9.25L1.7 6.18L6.05 5.55L8 1.6Z" />
                    </svg>
                    
                    <span>Fav</span>
                    {favCount > 0 && (
                      <span className="text-[11.5px] font-normal opacity-75">{favCount}</span>
                    )}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={filterTab === "all"}
                    onClick={() => {
                      setFilterTab("all");
                      setHoveredModelId(null);
                    }}
                    className={`aic-model-filter-pill ${filterTab === "all" ? "active" : ""}`}
                  >
                    <span>All</span>
                    <span className="text-[11.5px] font-normal opacity-70">{models.length}</span>
                  </button>
                </div>

                <div className="flex flex-col gap-0.5">
                  {visibleModels.length === 0 ? (
                    <div
                      className="px-3 py-3 text-center text-[13px] tracking-[-0.01em]"
                      style={{ color: "var(--aic-ink-2)" }}
                    >
                      {filterTab === "fav" ? (
                        <>
                          No favourite models yet. Switch to{" "}
                          <button
                            type="button"
                            onClick={() => setFilterTab("all")}
                            className="font-medium underline"
                            style={{ color: "var(--aic-ink)" }}
                          >
                            all
                          </button>{" "}
                          and press ★ to add.
                        </>
                      ) : (
                        "No matching models"
                      )}
                    </div>
                  ) : (
                    visibleModels.map((model) => {
                      const isSelected = model.key === activeKey;
                      const isHovered =
                        model.key === hoveredModelId && searchQuery.trim().length === 0;
                      return (
                        <div
                          key={model.key}
                          onClick={(event) => selectModel(event, model.key)}
                          onMouseEnter={() => {
                            clearHideEffortTimeout();
                            isHoveringRowRef.current = true;
                            if (pointerReady) setHoveredModelId(model.key);
                          }}
                          onMouseMove={() => {
                            clearHideEffortTimeout();
                            isHoveringRowRef.current = true;
                            if (!pointerReady) setPointerReady(true);
                            if (hoveredModelId !== model.key) setHoveredModelId(model.key);
                          }}
                          onMouseLeave={() => {
                            isHoveringRowRef.current = false;
                            scheduleHideEffortSubmenu();
                          }}
                          className={`aic-model-row ${isHovered ? "active-hover" : ""}`}
                        >
                          <div className="flex min-w-0 items-center gap-2 pr-1">
                            <BrandMark
                              brand={brandForAgent(providerOf(model.key), modelOf(model.key))}
                              name={model.tag || model.name}
                              size={26}
                            />
                            <span className="min-w-0 truncate text-[14.5px]">
                              <span className="font-medium">{model.name}</span>
                              <span className="ml-1 font-normal" style={{ color: "var(--aic-ink-2)" }}>
                                {levelOf(model.key)}
                              </span>
                            </span>
                            <button
                              type="button"
                              onClick={(event) => toggleFavourite(event, model.key)}
                              className={`aic-fav-star-btn ${
                                favourites.has(model.key) ? "starred" : ""
                              }`}
                              title={
                                favourites.has(model.key)
                                  ? "Remove from favourites"
                                  : "Add to favourites"
                              }
                              aria-label={`Toggle favourite for ${model.name}`}
                            >
                              <svg
                                width="13.5"
                                height="13.5"
                                viewBox="0 0 16 16"
                                fill={favourites.has(model.key) ? "#FACC15" : "none"}
                                stroke={
                                  favourites.has(model.key) ? "#FACC15" : "currentColor"
                                }
                                strokeWidth="1.3"
                                strokeLinejoin="round"
                              >
                                <path d="M8 1.6L9.95 5.55L14.3 6.18L11.15 9.25L11.89 13.58L8 11.53L4.11 13.58L4.85 9.25L1.7 6.18L6.05 5.55L8 1.6Z" />
                              </svg>
                            </button>
                          </div>
                          {isSelected && <CheckmarkIcon />}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Effort submenu */}
              <div
                onClick={(event) => event.stopPropagation()}
                onMouseEnter={() => {
                  clearHideEffortTimeout();
                  isHoveringEffortRef.current = true;
                }}
                onMouseLeave={() => {
                  isHoveringEffortRef.current = false;
                  scheduleHideEffortSubmenu();
                }}
                style={{ bottom: `${effortBottomOffsetPx}px` }}
                className={`aic-glass-popover aic-effort-submenu-bridge ${
                  isEffortMenuVisible ? "aic-popover-visible" : "aic-popover-hidden"
                } absolute z-30 w-[148px] rounded-[18px] p-2`}
              >
                <div
                  className="px-2.5 py-1.5 text-[14.5px] font-medium tracking-[-0.011em]"
                  style={{ color: "var(--aic-ink-2)" }}
                >
                  {t("promptBar.effortLabel")}
                </div>
                <div className="flex flex-col gap-0.5">
                  {hoveredModel &&
                    efforts.map((effort) => (
                      <button
                        key={effort}
                        type="button"
                        onClick={(event) =>
                          selectEffort(event, hoveredModel.key, effort)
                        }
                        className="aic-mode-menu-item h-[34px] w-full px-2.5 text-[14.5px]"
                      >
                        <span>{effort}</span>
                        {levelOf(hoveredModel.key) === effort && <CheckmarkIcon />}
                      </button>
                    ))}
                </div>
              </div>
            </div>
          </div>

          {/* Right controls */}
          <div className="flex items-center gap-1.5">
            {onToggleVoice && (
              <button
                type="button"
                onClick={onToggleVoice}
                aria-pressed={voiceMode}
                title={voiceMode ? "Stop continuous voice" : "Continuous voice"}
                className={`aic-pill-control aic-voice-btn ${voiceMode ? "expanded" : ""}`}
              >
                <span
                  className="flex shrink-0 items-center justify-center"
                  style={{ color: "currentColor" }}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      voiceMode ? "animate-pulse bg-red-500" : "bg-current opacity-60"
                    }`}
                  />
                </span>
                <span className="aic-record-label">{voiceMode ? "Listening" : "Voice"}</span>
              </button>
            )}
            <button
              type="button"
              onClick={toggleDictate}
              disabled={transcribing}
              className={`aic-pill-control aic-record-btn ${
                listening ? "expanded recording" : transcribing ? "expanded transcribing" : ""
              }`}
              aria-label={
                transcribing
                  ? "Transcribing"
                  : listening
                    ? t("promptBar.stopDictation")
                    : t("promptBar.dictate")
              }
              aria-pressed={listening}
              aria-busy={transcribing}
              title={
                transcribing
                  ? "Transcribing…"
                  : listening
                    ? t("promptBar.stopDictation")
                    : t("promptBar.dictate")
              }
            >
              <span className="flex shrink-0 items-center justify-center" style={{ color: "currentColor" }}>
                {listening || transcribing ? (
                  <span className="flex h-3 items-center gap-[2.5px]">
                    <i className="aic-eq" />
                    <i className="aic-eq" />
                    <i className="aic-eq" />
                  </span>
                ) : (
                  <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <rect x="5.5" y="1.8" width="5" height="7.6" rx="2.5" stroke="currentColor" strokeWidth="1.45" />
                    <path d="M3.2 7.2C3.2 9.85 5.35 12 8 12C10.65 12 12.8 9.85 12.8 7.2" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" />
                    <path d="M8 12V14.2M5.8 14.2H10.2" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" />
                  </svg>
                )}
              </span>
              <span className="aic-record-label">
                {transcribing
                  ? "Transcribing"
                  : listening
                    ? formatSeconds(recordingSeconds)
                    : "Record"}
              </span>
            </button>

            {busy && canSend && (
              <button
                type="button"
                onClick={submitDraft}
                className="aic-queue-btn"
                aria-label={t("promptBar.queueSend")}
                title={t("promptBar.queueSend")}
              >
                <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path d="M2.5 4.5h7M2.5 8h5M2.5 11.5h3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                  <path d="M10 8h4M11.8 5.8 14 8l-2.2 2.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            )}

            <button
              type="button"
              onClick={send}
              disabled={!busy && !canSend}
              className={`aic-submit-btn ${busy || canSend ? "ready" : ""}`}
              aria-label={busy ? "Stop" : "Send"}
              data-pressed={pressed ? "" : undefined}
              onPointerDown={() => setPressed(true)}
              onPointerUp={() => setPressed(false)}
              onPointerLeave={() => setPressed(false)}
            >
              {busy ? (
                <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
                  <rect x="2" y="2" width="8" height="8" rx="1.5" />
                </svg>
              ) : (
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path
                    d="M8 12.8V3.2M8 3.2L3.8 7.4M8 3.2L12.2 7.4"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              )}
            </button>
          </div>
        </div>
      </section>

      {voiceNotice && (
        <p className="mt-1.5 px-2 text-[11px] leading-4 text-[var(--warning)]">
          {voiceNotice}
        </p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Styles                                                              */
/* ------------------------------------------------------------------ */

/** `#rgb` / `#rrggbb` → channels; null when the string is not a hex color. */
function parseHexColor(hex: string): [number, number, number] | null {
  const h = hex.trim().replace(/^#/, "");
  if (!/^([0-9a-f]{3}|[0-9a-f]{6})$/i.test(h)) return null;
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function channelToLinear(channel: number): number {
  const s = channel / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance (0 = black, 1 = white). */
function relativeLuminance(rgb: [number, number, number]): number {
  const [r, g, b] = rgb.map(channelToLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Ink and surface variables for a custom composer background, so every label,
 * icon, pill and menu stays readable whatever color the user picked. Without
 * this, a light card in a dark theme would keep white text on white.
 */
function cardColorVars(background: string): Record<string, string> {
  const rgb = parseHexColor(background);
  if (!rgb) return {};
  // 0.179 is where near-black and near-white text have equal contrast, so
  // every color gets whichever ink is more readable.
  const light = relativeLuminance(rgb) > 0.179;
  const ink = light ? "#111111" : "#f5f5f5";
  const ink2 = light ? "rgba(17,17,17,0.72)" : "rgba(245,245,245,0.72)";
  const ink3 = light ? "rgba(17,17,17,0.55)" : "rgba(245,245,245,0.55)";
  const mix = (alpha: number) =>
    light ? `rgba(0,0,0,${alpha})` : `rgba(255,255,255,${alpha})`;
  return {
    "--aic-ink": ink,
    "--aic-ink-2": ink2,
    "--aic-ink-3": ink3,
    "--aic-placeholder": ink3,
    "--aic-icon": ink,
    "--aic-chevron": ink3,
    "--aic-pill": mix(0.05),
    "--aic-pill-hover": mix(0.1),
    "--aic-pill-border": mix(0.14),
    "--aic-pill-hover-border": mix(0.28),
    "--aic-ghost-hover": mix(0.07),
    "--aic-ghost-hover-border": mix(0.12),
    "--aic-popover": light ? "#ffffff" : "#1c1c1c",
    "--aic-popover-border": mix(0.16),
    "--aic-menu-hover": mix(0.07),
    "--aic-row-hover": mix(0.06),
    "--aic-track": mix(0.08),
    "--aic-track-border": mix(0.8),
    "--aic-filter-active": mix(0.12),
    "--aic-filter-active-border": mix(0.2),
    "--aic-submit-bg": mix(0.05),
    "--aic-submit-border": mix(0.11),
    "--aic-submit-ink": ink3,
    "--aic-submit-ready-bg": ink,
    "--aic-submit-ready-ink": background,
    // "--aic-card-border": mix(0.16),
  };
}

const STYLE = `
.aic-root {
  --aic-card: var(--bg-panel);
  --aic-pill: var(--fill-0);
  --aic-pill-hover: var(--fill-1);
  --aic-pill-border: var(--border);
  --aic-pill-hover-border: var(--border-strong);
  --aic-ghost-hover: var(--fill-1);
  --aic-ghost-hover-border: var(--fill-2);
  --aic-popover: var(--bg-elevated);
  --aic-popover-border: var(--border-strong);
  --aic-menu-hover: var(--fill-2);
  --aic-row-hover: var(--fill-2);
  --aic-track: var(--fill-1);
  --aic-track-border: var(--border);
  --aic-filter-active: var(--fill-2);
  --aic-filter-active-border: var(--border);
  --aic-ink: var(--text-primary);
  --aic-ink-2: var(--text-secondary);
  --aic-ink-3: var(--text-muted);
  --aic-placeholder: var(--text-muted);
  --aic-icon: var(--text-primary);
  --aic-chevron: var(--text-muted);
  --aic-submit-bg: var(--fill-0);
  --aic-submit-border: var(--border);
  --aic-submit-ink: var(--text-muted);
  --aic-submit-ready-bg: var(--text-primary);
  --aic-submit-ready-ink: var(--bg-base);
  --aic-chip-bg: var(--fill-1);
  --aic-chip-border: var(--border);
  --aic-spark: #25f00a;
  --aic-shadow: 0 28px 40px -17px rgba(0, 0, 0, 1);
}

.aic-composer-card {
  position: relative;
  isolation: isolate;
  width: 100%;
  background: var(--aic-card);
  border-radius: 20px;
  border: 1px solid var(--aic-card-border);
  box-shadow: var(--aic-shadow);
  padding: 14px 14px 11px 14px;
  transition: background-color 0.25s ease, border-color 0.2s ease, box-shadow 0.25s ease;
}

.aic-composer-card:focus-within {
  border-color: var(--aic-pill-hover-border);
  outline: none;
  box-shadow: none;
}

.aic-composer-card::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -1;
  border-radius: inherit;
  pointer-events: none;
  opacity: 0;
  background: radial-gradient(140% 120% at 0% 100%, color-mix(in srgb, var(--aic-spark) 26%, transparent), transparent 62%);
  transition: opacity 0.5s ease;
}

.aic-root[data-max] .aic-composer-card::before {
  opacity: 1;
}

.aic-prompt-input {
  width: 100%;
  background: transparent;
  border: none;
  outline: none;
  box-shadow: none;
  resize: none;
  color: var(--aic-ink);
  font-family: inherit;
  font-size: 15px;
  line-height: 1.5;
  font-weight: 400;
  letter-spacing: -0.011em;
  min-height: 22px;
  max-height: 150px;
  padding: 0 2px;
  margin-bottom: 12px;
  user-select: text;
  transition: color 0.2s ease;
}

.aic-prompt-input:focus {
  outline: none;
  box-shadow: none;
}

.aic-prompt-input::placeholder {
  color: var(--aic-placeholder);
  opacity: 1;
}

.aic-pill-control {
  height: 34px;
  border-radius: 9999px;
  background: var(--aic-pill);
  border: 2px solid var(--aic-pill-border);
  color: var(--aic-ink);
  font-family: inherit;
  display: inline-flex;
  align-items: center;
  cursor: pointer;
  position: relative;
  overflow: hidden;
  transition:
    width 0.28s cubic-bezier(0.22, 1, 0.36, 1),
    background-color 0.18s ease,
    border-color 0.18s ease,
    color 0.18s ease,
    transform 0.12s ease;
}

.aic-pill-control:hover:not(:disabled) {
  background: var(--aic-pill-hover);
  border-color: var(--aic-pill-hover-border);
}

.aic-pill-control:active:not(:disabled) {
  transform: scale(0.98);
}

.aic-pill-control:disabled {
  opacity: 0.55;
  cursor: default;
}

.aic-add-files-btn {
  width: 37px;
  padding: 0 9px;
  justify-content: flex-start;
}

.aic-add-files-btn.expanded {
  width: 104px;
  padding: 0 11px 0 9px;
}

.aic-add-files-label {
  opacity: 0;
  transform: translateX(-6px);
  white-space: nowrap;
  font-size: 14px;
  font-weight: 400;
  letter-spacing: -0.011em;
  margin-left: 6px;
  transition:
    opacity 0.2s cubic-bezier(0.22, 1, 0.36, 1),
    transform 0.24s cubic-bezier(0.22, 1, 0.36, 1);
  pointer-events: none;
}

.aic-add-files-btn.expanded .aic-add-files-label {
  opacity: 1;
  transform: translateX(0);
}

.aic-mode-btn {
  padding: 0 11px 0 13px;
  gap: 6px;
  font-size: 14.5px;
  font-weight: 500;
  letter-spacing: -0.011em;
}

.aic-model-trigger-btn {
  height: 34px;
  border-radius: 9999px;
  padding: 0 9px 0 6px;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  /* A long model name must truncate, not widen the control row and push the
     other buttons onto a new line. */
  max-width: min(240px, 46vw);
  overflow: hidden;
  white-space: nowrap;
  background: transparent;
  border: 1px solid transparent;
  color: var(--aic-ink);
  font-family: inherit;
  font-size: 14.5px;
  font-weight: 500;
  letter-spacing: -0.011em;
  cursor: pointer;
  transition:
    background-color 0.2s ease,
    border-color 0.2s ease,
    color 0.2s ease,
    padding 0.24s cubic-bezier(0.22, 1, 0.36, 1);
}

.aic-model-trigger-btn:hover:not(:disabled) {
  background: var(--aic-ghost-hover);
  border-color: var(--aic-ghost-hover-border);
}

.aic-model-trigger-btn:disabled {
  opacity: 0.55;
  cursor: default;
}

.aic-voice-btn {
  width: 34px;
  padding: 0 9px;
  justify-content: flex-start;
}

.aic-voice-btn.expanded {
  width: 104px;
  padding: 0 12px 0 9px;
  color: var(--danger);
  border-color: color-mix(in srgb, var(--danger) 40%, transparent);
  background: color-mix(in srgb, var(--danger) 12%, transparent);
}

.aic-voice-btn.expanded .aic-record-label {
  opacity: 1;
  transform: translateX(0);
}

.aic-record-btn {
  width: 34px;
  padding: 0 9px;
  justify-content: flex-start;
}

.aic-record-btn.expanded {
  width: 108px;
  padding: 0 12px 0 9px;
}

.aic-record-btn.recording {
  background: color-mix(in srgb, var(--danger) 16%, transparent);
  border-color: color-mix(in srgb, var(--danger) 45%, transparent);
  color: var(--danger);
}

.aic-record-btn.transcribing {
  background: color-mix(in srgb, var(--accent) 14%, transparent);
  border-color: color-mix(in srgb, var(--accent) 40%, transparent);
  color: var(--accent);
  cursor: progress;
  /* "Transcribing" is longer than the idle timer. */
  width: 128px;
}

.aic-record-label {
  opacity: 0;
  transform: translateX(6px);
  white-space: nowrap;
  font-size: 13.5px;
  font-weight: 500;
  letter-spacing: -0.011em;
  margin-left: 6px;
  transition:
    opacity 0.2s cubic-bezier(0.22, 1, 0.36, 1),
    transform 0.24s cubic-bezier(0.22, 1, 0.36, 1);
  pointer-events: none;
}

.aic-record-btn.expanded .aic-record-label {
  opacity: 1;
  transform: translateX(0);
}

.aic-submit-btn {
  width: 34px;
  height: 34px;
  border-radius: 9999px;
  background: var(--aic-submit-bg);
  border: 1px solid var(--aic-submit-border);
  color: var(--aic-submit-ink);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all 0.18s ease;
}

.aic-submit-btn.ready {
  background: var(--aic-submit-ready-bg);
  color: var(--aic-submit-ready-ink);
}

.aic-submit-btn:disabled {
  cursor: default;
}

.aic-submit-btn[data-pressed] {
  transform: scale(0.95);
}

.aic-queue-btn {
  width: 34px;
  height: 34px;
  border-radius: 9999px;
  background: var(--aic-pill);
  color: var(--aic-ink-2);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all 0.18s ease;
}

.aic-queue-btn:hover {
  background: var(--aic-pill-hover);
  border-color: var(--aic-pill-hover-border);
  color: var(--aic-ink);
}

.aic-queue-btn:active {
  transform: scale(0.95);
}

.aic-glass-popover {
  border: 2px solid var(--aic-popover-border);
  //box shadow not needed
  // box-shadow: 0 18px 40px -12px rgba(0, 0, 0, 0.55);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  transform-origin: bottom left;
  transition:
    opacity 0.18s cubic-bezier(0.22, 1, 0.36, 1),
    transform 0.2s cubic-bezier(0.22, 1, 0.36, 1),
    bottom 0.18s cubic-bezier(0.22, 1, 0.36, 1),
    background 0.22s ease,
    border-color 0.22s ease;
}

.aic-popover-hidden {
  display: none;
}

.aic-popover-visible {
  opacity: 1;
  transform: translateY(0) scale(1);
  pointer-events: auto;
  animation: aic-pop 0.18s cubic-bezier(0.22, 1, 0.36, 1);
}

.aic-effort-submenu-bridge {
  left: 278px;
}

@media (max-width: 760px) {
  /* Not enough room to the right of the model menu: open leftward instead. */
  .aic-effort-submenu-bridge {
    left: auto;
    right: calc(100% + 10px);
  }
  .aic-effort-submenu-bridge::before {
    left: auto;
    right: -16px;
  }
}

.aic-effort-submenu-bridge::before {
  content: "";
  position: absolute;
  top: -8px;
  bottom: -8px;
  left: -16px;
  width: 16px;
}

.aic-mode-menu-item {
  height: 36px;
  padding: 0 14px;
  border-radius: 11px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border: none;
  background: transparent;
  font-family: inherit;
  font-size: 15px;
  font-weight: 500;
  letter-spacing: -0.011em;
  color: var(--aic-ink);
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.aic-mode-menu-item:hover {
  background: var(--aic-menu-hover);
}

.aic-model-filter-bar {
  display: flex;
  align-items: center;
  padding: 2px;
  margin: 2px 6px 6px 6px;
  border-radius: 9999px;
  background: var(--aic-track);
  border: 1px solid var(--aic-track-border);
}

.aic-model-filter-pill {
  flex: 1;
  height: 26px;
  padding: 0 10px;
  border-radius: 9999px;
  font-family: inherit;
  font-size: 13.5px;
  font-weight: 500;
  letter-spacing: -0.012em;
  color: var(--aic-ink-2);
  background: transparent;
  border: 1px solid transparent;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  cursor: pointer;
  transition:
    color 0.16s ease,
    background-color 0.18s cubic-bezier(0.22, 1, 0.36, 1),
    border-color 0.18s ease,
    box-shadow 0.18s ease;
}

.aic-model-filter-pill:hover {
  color: var(--aic-ink);
}

.aic-model-filter-pill.active {
  color: var(--aic-ink);
  background: var(--aic-filter-active);
  border-color: var(--aic-filter-active-border);
}

.aic-fav-star-btn {
  width: 22px;
  height: 22px;
  border-radius: 9999px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--aic-ink-3);
  background: transparent;
  border: none;
  padding: 0;
  cursor: pointer;
  flex-shrink: 0;
  transition: transform 0.16s cubic-bezier(0.22, 1, 0.36, 1), color 0.16s ease;
}

.aic-fav-star-btn:hover {
  color: #facc15;
  transform: scale(1.16);
}

.aic-fav-star-btn.starred {
  color: #facc15;
}

.aic-fav-star-btn:active {
  transform: scale(0.9);
}

.aic-model-row {
  min-height: 38px;
  padding: 0 11px 0 6px;
  border-radius: 9999px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-family: inherit;
  letter-spacing: -0.011em;
  cursor: pointer;
  transition: background-color 0.14s ease;
}

.aic-model-row:hover,
.aic-model-row.active-hover {
  background: var(--aic-row-hover);
}

.aic-search-row-wrap {
  overflow: hidden;
  max-height: 0;
  opacity: 0;
  transition:
    max-height 0.24s cubic-bezier(0.22, 1, 0.36, 1),
    opacity 0.2s ease,
    margin-bottom 0.2s ease;
  margin-bottom: 0;
}

.aic-search-row-wrap.revealed {
  max-height: 42px;
  opacity: 1;
  margin-bottom: 4px;
}

.aic-chip {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 26px;
  border-radius: 8px;
  padding: 0 6px 0 8px;
  font-size: 12px;
  color: var(--aic-ink);
  background: var(--aic-chip-bg);
  border: 1px solid var(--aic-chip-border);
  animation: aic-pop 0.2s cubic-bezier(0.23, 1, 0.32, 1) both;
}

.aic-chip-x {
  display: inline-grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: inherit;
  opacity: 0.6;
  cursor: pointer;
  font-size: 10px;
  transition: opacity 0.12s ease, background-color 0.12s ease;
}

.aic-chip-x:hover {
  opacity: 1;
  background: var(--fill-2);
}

.aic-eq {
  display: block;
  width: 2.5px;
  height: 100%;
  border-radius: 9999px;
  background: currentColor;
  transform-origin: center;
  animation: aic-eq 900ms ease-in-out infinite;
}

.aic-eq:nth-child(2) { animation-delay: 150ms; }
.aic-eq:nth-child(3) { animation-delay: 300ms; }

@keyframes aic-pop {
  from { opacity: 0; transform: translateY(4px) scale(0.98); }
}

@keyframes aic-eq {
  0%, 100% { transform: scaleY(0.35); }
  50% { transform: scaleY(1); }
}

@media (prefers-reduced-motion: reduce) {
  .aic-glass-popover,
  .aic-pill-control,
  .aic-record-btn,
  .aic-chip {
    transition: none;
    animation: none;
  }
  .aic-eq {
    animation: none;
  }
}
`;
