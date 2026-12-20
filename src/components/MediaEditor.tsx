/*
 Author : madhusudhan
 * In-app Media Editor — edit images/videos yourself, or let a vision-capable
 * agent do it through the media_editor_* tools. Both sides share one state:
 * this component registers a MediaEditorApi in mediaEditorState.ts, and the
 * agent tools read a rendered snapshot (canvas / current frame) after every
 * change so they can verify their own edits.
 *
 * Images render on <canvas> (adjustments, rotate/flip, crop, brush, text,
 * resize) and export through the base64 native bridge. Video has no
 * <video> element (file:// playback is blocked by webSecurity); instead it
 * shows an ffmpeg filmstrip + extracted frames, with trim in/out exported
 * through ffmpeg — the same engine the media_* agent tools use.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { invoke, openDialog, saveDialog } from "../native";
import {
  consumePendingMediaPath,
  DEFAULT_ADJUSTMENTS,
  registerMediaEditorApi,
  subscribeMediaEditorOpen,
  type BrushStroke,
  type CropRect,
  type ImageAdjustments,
  type MediaEditorApi,
  type MediaEditorImageState,
  type MediaEditorOps,
  type MediaEditorState,
  type MediaEditorVideoState,
} from "../mediaEditorState";
import { IoPauseOutline, IoPlay } from "react-icons/io5";
import TrimRange, { type TrimPoints } from "./TrimRange";

const IMAGE_EXTS = ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "avif"];
const VIDEO_EXTS = ["mp4", "mov", "webm", "mkv", "avi", "m4v"];

const extOf = (p: string) => (p.split(".").pop() ?? "").toLowerCase();
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const clamp01 = (v: number) => clamp(v, 0, 1);
const shQuote = (p: string) => `'${p.replace(/'/g, `'\\''`)}'`;

async function runShell(
  command: string,
  timeoutSecs = 300,
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  const res = await invoke<Record<string, unknown>>("run_command", {
    command,
    cwd: null,
    timeoutSecs,
    background: false,
  });
  return {
    exitCode: typeof res.exitCode === "number" ? res.exitCode : -1,
    stdout: typeof res.stdout === "string" ? res.stdout : "",
    stderr: typeof res.stderr === "string" ? res.stderr : "",
  };
}

function loadHtmlImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("could not decode image file"));
    img.src = dataUrl;
  });
}

function renderImageCanvas(
  doc: MediaEditorImageState,
  img: HTMLImageElement,
  opts: { forExport?: boolean; applyCrop?: boolean } = {},
): HTMLCanvasElement {
  const rot = ((doc.rotation % 360) + 360) % 360;
  const swap = rot === 90 || rot === 270;
  const baseW = swap ? doc.height : doc.width;
  const baseH = swap ? doc.width : doc.height;
  const outW = opts.forExport && doc.resizeWidth ? doc.resizeWidth : baseW;
  const scale = outW / Math.max(1, baseW);
  const outH = Math.max(1, Math.round(baseH * scale));
  const full = document.createElement("canvas");
  full.width = outW;
  full.height = outH;
  const ctx = full.getContext("2d");
  if (!ctx) return full;
  const a = doc.adjustments;
  // Exposure multiplies the brightness filter (2^exposure, like a camera stop).
  const exposure = Math.pow(2, doc.exposure ?? 0);
  ctx.filter =
    `brightness(${(a.brightness * exposure).toFixed(2)}%) contrast(${a.contrast}%) saturate(${a.saturation}%) ` +
    `blur(${a.blur * scale}px) grayscale(${a.grayscale}%) hue-rotate(${a.hue ?? 0}deg) sepia(${a.sepia ?? 0}%) invert(${a.invert ?? 0}%)`;
  ctx.translate(outW / 2, outH / 2);
  ctx.rotate((rot * Math.PI) / 180);
  ctx.scale(doc.flipH ? -1 : 1, doc.flipV ? -1 : 1);
  ctx.drawImage(img, (-doc.width * scale) / 2, (-doc.height * scale) / 2, doc.width * scale, doc.height * scale);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.filter = "none";

  // White balance: warm/cool + green/magenta washes over the photo only.
  const temp = doc.temperature ?? 0;
  const tint = doc.tint ?? 0;
  if (temp !== 0 || tint !== 0) {
    ctx.globalCompositeOperation = "overlay";
    if (temp !== 0) {
      ctx.fillStyle = temp > 0
        ? `rgba(255,140,50,${(Math.abs(temp) / 100 * 0.28).toFixed(3)})`
        : `rgba(60,140,255,${(Math.abs(temp) / 100 * 0.28).toFixed(3)})`;
      ctx.fillRect(0, 0, outW, outH);
    }
    if (tint !== 0) {
      ctx.fillStyle = tint > 0
        ? `rgba(255,60,220,${(Math.abs(tint) / 100 * 0.2).toFixed(3)})`
        : `rgba(60,255,120,${(Math.abs(tint) / 100 * 0.2).toFixed(3)})`;
      ctx.fillRect(0, 0, outW, outH);
    }
    ctx.globalCompositeOperation = "source-over";
  }

  // Unsharp mask: original + amount * (original − 3×3 box blur).
  const sharp = doc.sharpen ?? 0;
  if (sharp > 0 && outW * outH <= 12_000_000) {
    try {
      const src = ctx.getImageData(0, 0, outW, outH);
      const blurred = ctx.getImageData(0, 0, outW, outH);
      const d = blurred.data;
      const sd = src.data;
      const k = Math.max(0.15, sharp / 2);
      for (let y = 1; y < outH - 1; y++) {
        for (let x = 1; x < outW - 1; x++) {
          const i = (y * outW + x) * 4;
          for (let c = 0; c < 3; c++) {
            const avg =
              (sd[i - outW * 4 - 4 + c] + sd[i - outW * 4 + c] + sd[i - outW * 4 + 4 + c] +
                sd[i - 4 + c] + sd[i + c] + sd[i + 4 + c] +
                sd[i + outW * 4 - 4 + c] + sd[i + outW * 4 + c] + sd[i + outW * 4 + 4 + c]) / 9;
            d[i + c] = Math.max(0, Math.min(255, sd[i + c] + k * (sd[i + c] - avg)));
          }
        }
      }
      ctx.putImageData(blurred, 0, 0);
    } catch {
      /* tainted or huge canvas: skip sharpening */
    }
  }
  // Brush paint lives on its own overlay so eraser strokes can remove paint
  // (destination-out on the overlay only — never the photo underneath).
  if (doc.strokes.length) {
    const overlay = document.createElement("canvas");
    overlay.width = outW;
    overlay.height = outH;
    const octx = overlay.getContext("2d");
    if (octx) {
      const drawStroke = (sctx: CanvasRenderingContext2D, stroke: (typeof doc.strokes)[number], erase: boolean) => {
        if (stroke.points.length === 0) return;
        sctx.save();
        sctx.globalAlpha = stroke.opacity ?? 1;
        sctx.globalCompositeOperation = erase ? "destination-out" : "source-over";
        sctx.strokeStyle = erase ? "rgba(0,0,0,1)" : stroke.color;
        sctx.lineWidth = Math.max(1, stroke.size * outW);
        sctx.lineJoin = "round";
        sctx.lineCap = "round";
        sctx.beginPath();
        stroke.points.forEach((p, i) => {
          const x = p.x * outW;
          const y = p.y * outH;
          if (i === 0) sctx.moveTo(x, y);
          else sctx.lineTo(x, y);
        });
        if (stroke.points.length === 1) {
          const p = stroke.points[0];
          sctx.moveTo(p.x * outW, p.y * outH);
          sctx.lineTo(p.x * outW + 0.01, p.y * outH + 0.01);
        }
        sctx.stroke();
        sctx.restore();
      };
      for (const s of doc.strokes) if (!s.erase) drawStroke(octx, s, false);
      for (const s of doc.strokes) if (s.erase) drawStroke(octx, s, true);
      ctx.drawImage(overlay, 0, 0);
    }
  }
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const t of doc.texts) {
    ctx.fillStyle = t.color;
    ctx.font = `700 ${Math.max(8, t.size * outW)}px sans-serif`;
    ctx.fillText(t.text, t.x * outW, t.y * outH);
  }
  for (const sh of doc.shapes ?? []) {
    const x1 = clamp01(sh.x1) * outW;
    const y1 = clamp01(sh.y1) * outH;
    const x2 = clamp01(sh.x2) * outW;
    const y2 = clamp01(sh.y2) * outH;
    ctx.strokeStyle = sh.color;
    ctx.fillStyle = sh.color;
    ctx.lineWidth = Math.max(1, (sh.size || 0.006) * outW);
    ctx.lineCap = "round";
    if (sh.type === "rect") {
      const x = Math.min(x1, x2);
      const y = Math.min(y1, y2);
      const w = Math.abs(x2 - x1);
      const h = Math.abs(y2 - y1);
      if (sh.filled) ctx.fillRect(x, y, w, h);
      else ctx.strokeRect(x, y, w, h);
    } else if (sh.type === "ellipse") {
      ctx.beginPath();
      ctx.ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.abs(x2 - x1) / 2, Math.abs(y2 - y1) / 2, 0, 0, Math.PI * 2);
      if (sh.filled) ctx.fill();
      else ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      if (sh.type === "arrow") {
        const ang = Math.atan2(y2 - y1, x2 - x1);
        const head = Math.max(6, ctx.lineWidth * 4);
        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - head * Math.cos(ang - Math.PI / 7), y2 - head * Math.sin(ang - Math.PI / 7));
        ctx.lineTo(x2 - head * Math.cos(ang + Math.PI / 7), y2 - head * Math.sin(ang + Math.PI / 7));
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  // Redactions last among content layers: mosaic the region so nothing
  // underneath (text, strokes) can leak through.
  for (const r of doc.redactions ?? []) {
    const x = Math.round(clamp01(r.x) * outW);
    const y = Math.round(clamp01(r.y) * outH);
    const w = Math.max(1, Math.round(clamp01(r.width) * outW));
    const h = Math.max(1, Math.round(clamp01(r.height) * outH));
    const block = Math.max(2, Math.round((r.block ?? 14) * scale));
    const small = document.createElement("canvas");
    small.width = Math.max(1, Math.ceil(w / block));
    small.height = Math.max(1, Math.ceil(h / block));
    const sctx = small.getContext("2d");
    if (!sctx) continue;
    sctx.drawImage(full, x, y, w, h, 0, 0, small.width, small.height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(small, 0, 0, small.width, small.height, x, y, w, h);
    ctx.imageSmoothingEnabled = true;
  }

  const vig = doc.vignette ?? 0;
  if (vig > 0) {
    const grad = ctx.createRadialGradient(
      outW / 2, outH / 2, Math.min(outW, outH) * 0.35,
      outW / 2, outH / 2, Math.max(outW, outH) * 0.72,
    );
    grad.addColorStop(0, "rgba(0,0,0,0)");
    grad.addColorStop(1, `rgba(0,0,0,${(clamp01(vig / 100) * 0.85).toFixed(3)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, outW, outH);
  }
  const crop = opts.applyCrop === false ? null : doc.crop;
  let out = full;
  if (crop) {
    const sx = Math.round(clamp01(crop.x) * outW);
    const sy = Math.round(clamp01(crop.y) * outH);
    const sw = Math.max(1, Math.round(clamp01(crop.width) * outW));
    const sh = Math.max(1, Math.round(clamp01(crop.height) * outH));
    out = document.createElement("canvas");
    out.width = sw;
    out.height = sh;
    const octx = out.getContext("2d");
    if (!octx) return full;
    octx.drawImage(full, sx, sy, sw, sh, 0, 0, sw, sh);
  }

  // Rounded corners + border are framing steps on the final canvas.
  const radius = clamp01(doc.cornerRadius ?? 0) * Math.min(out.width, out.height);
  const border = Math.max(0, doc.borderWidth ?? 0);
  if (radius > 0 || border > 0) {
    const framed = document.createElement("canvas");
    framed.width = out.width;
    framed.height = out.height;
    const fctx = framed.getContext("2d");
    if (!fctx) return out;
    const inset = border > 0 ? Math.max(1, (border * framed.width) / 2) : 0;
    const rr = Math.max(0, radius - inset);
    const path = (c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
      const k = Math.min(r, w / 2, h / 2);
      c.beginPath();
      c.moveTo(x + k, y);
      c.arcTo(x + w, y, x + w, y + h, k);
      c.arcTo(x + w, y + h, x, y + h, k);
      c.arcTo(x, y + h, x, y, k);
      c.arcTo(x, y, x + w, y, k);
      c.closePath();
    };
    if (radius > 0) {
      fctx.save();
      path(fctx, 0, 0, framed.width, framed.height, radius);
      fctx.clip();
      fctx.drawImage(out, 0, 0);
      fctx.restore();
      // Clear outside the rounded shape (clip only affects future draws).
      path(fctx, 0, 0, framed.width, framed.height, radius);
      fctx.globalCompositeOperation = "destination-in";
      fctx.fill();
      fctx.globalCompositeOperation = "source-over";
    } else {
      fctx.drawImage(out, 0, 0);
    }
    if (border > 0) {
      path(fctx, inset, inset, framed.width - inset * 2, framed.height - inset * 2, rr);
      fctx.strokeStyle = doc.borderColor || "#ffffff";
      fctx.lineWidth = inset * 2;
      fctx.stroke();
    }
    out = framed;
  }
  return out;
}

type ToolMode = "move" | "crop" | "brush" | "pick" | "pan";

interface EditorMenuItem {
  /** Menu text, e.g. "Open image". Omitted for separators. */
  label?: string;
  action?: () => void;
  disabled?: boolean;
  separator?: boolean;
}

/* */
//Dropdown function for the editor menu
function EditorMenu({
  label,
  open,
  onToggle,
  onClose,
  items,
}: {
  label: string;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  items: EditorMenuItem[];
}) {
  return (
    <div
      className="relative"
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
    >
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={onToggle}
        className={`flex items-center gap-1 rounded-[4px] px-2 py-[3px] text-[12px] leading-5 transition-colors [&_svg]:h-3.5 [&_svg]:w-3.5 ${
          open
            ? "bg-(--fill-1) text-[var(--text-primary)]"
            : "text-[var(--text-secondary)] hover:bg-(--fill-1) hover:text-[var(--text-primary)]"
        }`}
      >
        {label}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={onClose} />
          <div
            role="menu"
            aria-label={label}
            className="absolute left-0 top-full z-50 mt-0.5 min-w-44 rounded-md bg-[var(--bg-elevated)] p-1 shadow-xl ring-1 ring-white/10"
          >
            {items.map((item, i) =>
              item.separator ? (
                <div key={i} className="my-1 border-t border-(--border)" />
              ) : (
                <button
                  key={i}
                  type="button"
                  role="menuitem"
                  disabled={item.disabled}
                  onClick={() => {
                    onClose();
                    item.action?.();
                  }}
                  className="flex min-h-[24px] w-full items-center gap-1.5 rounded-[3px] px-2 text-left text-[12px] text-[var(--text-primary)] transition-colors hover:bg-(--fill-1) disabled:cursor-not-allowed disabled:opacity-40 [&_svg]:h-3.5 [&_svg]:w-3.5 [&_svg]:shrink-0"
                >
                  {item.label}
                </button>
              ),
            )}
          </div>
        </>
      )}
    </div>
  );
}

/** Labelled range slider used by the editor sidebars. */
function DocSlider({
  label,
  value,
  min,
  max,
  step,
  unit = "",
  onChange,
  onCommitStart,
  onCommitEnd,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  onChange: (v: number) => void;
  onCommitStart: () => void;
  onCommitEnd: () => void;
}) {
  return (
    <label className="block">
      <span className="flex justify-between text-[11px] text-[var(--text-secondary)]">
        <span>{label}</span>
        <span className="tabular-nums">{value}{unit}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        className="w-full"
        onPointerDown={onCommitStart}
        onPointerUp={onCommitEnd}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}

const FILTER_PRESETS: Array<{ name: string; adj: Partial<ImageAdjustments> }> = [
  { name: "Vivid", adj: { saturation: 170, contrast: 115 } },
  { name: "Mono", adj: { grayscale: 100, contrast: 110 } },
  { name: "Warm", adj: { saturation: 120, brightness: 105, hue: -15, sepia: 35 } },
  { name: "Faded", adj: { sepia: 20, contrast: 88, brightness: 108, saturation: 80 } },
  { name: "Cool", adj: { saturation: 110, hue: 18 } },
  { name: "Soft", adj: { contrast: 85, brightness: 110, blur: 0.6 } },
  { name: "Dramatic", adj: { contrast: 150, saturation: 130, brightness: 92 } },
];

export default function MediaEditor({
  visible = true,
  defaultVideoCrf = 20,
  defaultExportSpeed = 1,
  onAiEdit,
  onAiGenerate,
}: {
  visible?: boolean;
  /** Default x264 CRF for newly opened videos (Settings → Media editor). */
  defaultVideoCrf?: number;
  /** Default export speed for newly opened videos. */
  defaultExportSpeed?: number;
  /** Generative edit of the open image via a cloud image model; resolves to the saved path. */
  onAiEdit?: (prompt: string) => Promise<string>;
  /** Generate fresh media from a prompt; resolves to the saved path. */
  onAiGenerate?: (kind: "image" | "video", prompt: string) => Promise<string>;
}) {
  // Defaults come from Settings; a ref keeps the long-lived openPath/applyOps
  // callbacks reading the latest values without changing their identities.
  const defaultExportRef = useRef({
    crf: Math.max(14, Math.min(34, Math.round(Number(defaultVideoCrf) || 20))),
    speed: Math.max(0.5, Math.min(2, Number(defaultExportSpeed) || 1)),
  });
  useEffect(() => {
    defaultExportRef.current = {
      crf: Math.max(14, Math.min(34, Math.round(Number(defaultVideoCrf) || 20))),
      speed: Math.max(0.5, Math.min(2, Number(defaultExportSpeed) || 1)),
    };
  }, [defaultVideoCrf, defaultExportSpeed]);
  const [doc, setDocState] = useState<MediaEditorState | null>(null);
  const [msg, setMsg] = useState<string>("");
  const [mode, setMode] = useState<ToolMode>("move");
  const [brushColor, setBrushColor] = useState("#ff3b30");
  const [brushSize, setBrushSize] = useState(0.012);
  const [brushOpacity, setBrushOpacity] = useState(1);
  const [editorTab, setEditorTab] = useState("adjust");
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [sidebarHidden, setSidebarHidden] = useState(false);
  /** Show the unedited source while held (before/after compare). */
  const [compare, setCompare] = useState(false);
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiStatus, setAiStatus] = useState("");
  const [sidebarW, setSidebarW] = useState<number>(() => {
    try {
      const v = Number(localStorage.getItem("struct.mediaEditor.sidebarWidth"));
      return v >= 180 && v <= 420 ? v : 240;
    } catch {
      return 240;
    }
  });
  /** Live trim drag from TrimRange; committed to the document on release. */
  const [trimDraft, setTrimDraft] = useState<TrimPoints | null>(null);
  const [textDraft, setTextDraft] = useState("");
  const [pathDraft, setPathDraft] = useState("");
  const [pathOpen, setPathOpen] = useState(false);
  const [frameUrl, setFrameUrl] = useState<string | null>(null);
  const [stripUrl, setStripUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [previewCrop, setPreviewCrop] = useState<CropRect | null>(null);
  const [eraseMode, setEraseMode] = useState(false);
  const [zoomPct, setZoomPct] = useState<number | null>(null);
  const [videoSrc, setVideoSrc] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState(1);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPanning, setIsPanning] = useState(false);

  // Keep the fullscreen button honest: sync with the browser/Electron
  // fullscreen state, and make Escape reliably exit even if the platform
  // fullscreen shortcut doesn't reach us.
  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && document.fullscreenElement) {
        void document.exitFullscreen().catch(() => undefined);
      }
    };
    document.addEventListener("fullscreenchange", onChange);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  // Hidden (user switched back to Chat mid-edit): pause playback so a
  // hidden video doesn't keep playing sound nobody can see.
  useEffect(() => {
    if (!visible) {
      videoRef.current?.pause();
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPlaying(false);
    }
  }, [visible]);

  useEffect(() => {
    try {
      localStorage.setItem("struct.mediaEditor.sidebarWidth", String(sidebarW));
    } catch {
      /* storage unavailable: width just won't persist */
    }
  }, [sidebarW]);

  const sidebarDragRef = useRef<{ startX: number; startW: number } | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const docRef = useRef<MediaEditorState | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const historyRef = useRef<string[]>([]);
  const dragRef = useRef<
    | { kind: "crop"; start: { x: number; y: number } }
    | { kind: "brush"; stroke: BrushStroke }
    | { kind: "text"; index: number; dx: number; dy: number }
    | { kind: "pan"; startX: number; startY: number; ox: number; oy: number }
    | null
  >(null);
  const frameUrlRef = useRef<string | null>(null);
  const sliderSnap = useRef<string | null>(null);

  const setDoc = useCallback((next: MediaEditorState | null) => {
    docRef.current = next;
    setDocState(next);
  }, []);

  const redoRef = useRef<string[]>([]);
  const [histLen, setHistLen] = useState(0);
  const [redoLen, setRedoLen] = useState(0);
  const bumpHist = useCallback(() => {
    setHistLen(historyRef.current.length);
    setRedoLen(redoRef.current.length);
  }, []);

  const pushHistory = useCallback(() => {
    const cur = docRef.current;
    if (!cur) return;
    historyRef.current.push(JSON.stringify(cur));
    if (historyRef.current.length > 40) historyRef.current.shift();
    redoRef.current = [];
    bumpHist();
  }, [bumpHist]);

  const undo = useCallback(() => {
    const prev = historyRef.current.pop();
    if (!prev) return;
    const cur = docRef.current;
    if (cur) redoRef.current.push(JSON.stringify(cur));
    try {
      setDoc(JSON.parse(prev) as MediaEditorState);
    } catch {
      /* corrupted snapshot: ignore */
    }
    bumpHist();
  }, [bumpHist, setDoc]);

  const redo = useCallback(() => {
    const next = redoRef.current.pop();
    if (!next) return;
    const cur = docRef.current;
    if (cur) historyRef.current.push(JSON.stringify(cur));
    try {
      setDoc(JSON.parse(next) as MediaEditorState);
    } catch {
      /* corrupted snapshot: ignore */
    }
    bumpHist();
  }, [bumpHist, setDoc]);

  /* ── Rendering (image) ─────────────────────────────────────────────── */
  const drawDisplay = useCallback(() => {
    const canvas = canvasRef.current;
    const cur = docRef.current;
    const img = imgRef.current;
    if (!canvas || !cur || cur.kind !== "image" || !img) return;
    const source = compare
      ? {
          ...cur,
          adjustments: { ...DEFAULT_ADJUSTMENTS },
          exposure: 0,
          temperature: 0,
          tint: 0,
          sharpen: 0,
          vignette: 0,
          strokes: [],
          texts: [],
          shapes: [],
          redactions: [],
          borderWidth: 0,
          cornerRadius: 0,
        }
      : cur;
    const full = renderImageCanvas(source, img, { applyCrop: false });
    if (canvas.width !== full.width || canvas.height !== full.height) {
      canvas.width = full.width;
      canvas.height = full.height;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(full, 0, 0);
    const crop = previewCrop ?? cur.crop;
    if (crop) {
      const x = crop.x * canvas.width;
      const y = crop.y * canvas.height;
      const w = crop.width * canvas.width;
      const h = crop.height * canvas.height;
      ctx.fillStyle = "rgba(0,0,0,0.5)";
      ctx.fillRect(0, 0, canvas.width, y);
      ctx.fillRect(0, y + h, canvas.width, canvas.height - y - h);
      ctx.fillRect(0, y, x, h);
      ctx.fillRect(x + w, y, canvas.width - x - w, h);
      ctx.strokeStyle = "#ff3b30";
      ctx.lineWidth = Math.max(1, canvas.width / 800);
      ctx.strokeRect(x, y, w, h);
    }
  }, [compare, previewCrop]);

  useEffect(() => {
    drawDisplay();
  }, [doc, drawDisplay]);

  /* ── Video helpers ─────────────────────────────────────────────────── */
  const extractFrame = useCallback(async (path: string, atSecs: number): Promise<string | null> => {
    const tmp = `${path}.struct-frame.jpg`;
    const res = await runShell(
      `ffmpeg -y -v error -ss ${atSecs} -i ${shQuote(path)} -frames:v 1 -q:v 2 ${shQuote(tmp)}`,
      60,
    );
    if (res.exitCode !== 0) return null;
    const b64 = await runShell(`base64 -w0 ${shQuote(tmp)}`, 30);
    void invoke("fs_delete_file", { path: tmp }).catch(() => undefined);
    if (b64.exitCode !== 0 || !b64.stdout.trim()) return null;
    return `data:image/jpeg;base64,${b64.stdout.trim()}`;
  }, []);

  const probeVideo = useCallback(async (path: string) => {
    const res = await runShell(
      `ffprobe -v error -show_entries format=duration:stream=codec_type,width,height -of json ${shQuote(path)}`,
      30,
    );
    if (res.exitCode !== 0) {
      throw new Error(`ffprobe failed: ${(res.stderr || res.stdout).slice(0, 600)}`);
    }
    const parsed = JSON.parse(res.stdout) as {
      format?: { duration?: string };
      streams?: Array<{ codec_type?: string; width?: number; height?: number }>;
    };
    const videoStream = parsed.streams?.find((s) => s.codec_type === "video");
    return {
      durationSecs: Number(parsed.format?.duration ?? 0),
      width: videoStream?.width,
      height: videoStream?.height,
      hasAudio: (parsed.streams ?? []).some((s) => s.codec_type === "audio"),
    };
  }, []);

  const buildFilmstrip = useCallback(async (path: string, durationSecs: number): Promise<string | null> => {
    if (!(durationSecs > 0)) return null;
    const fps = Math.max(0.05, 10 / durationSecs);
    const tmp = `${path}.struct-strip.jpg`;
    const res = await runShell(
      `ffmpeg -y -v error -i ${shQuote(path)} -vf "fps=${fps.toFixed(4)},scale=384:-1,tile=10x1:padding=2:margin=2" -frames:v 1 ${shQuote(tmp)}`,
      120,
    );
    if (res.exitCode !== 0) return null;
    const b64 = await runShell(`base64 -w0 ${shQuote(tmp)}`, 30);
    void invoke("fs_delete_file", { path: tmp }).catch(() => undefined);
    if (b64.exitCode !== 0 || !b64.stdout.trim()) return null;
    return `data:image/jpeg;base64,${b64.stdout.trim()}`;
  }, []);

  
  const openPath = useCallback(
    async (path: string): Promise<MediaEditorState> => {
      const ext = extOf(path);
      setMsg(`Opening ${path}…`);
      setStripUrl(null);
      setFrameUrl(null);
      setVideoSrc(null);
      setZoomPct(null);
      setPlaying(false);
      frameUrlRef.current = null;
      historyRef.current = [];
      redoRef.current = [];
      bumpHist();
      if (IMAGE_EXTS.includes(ext)) {
        const dataUrl = await invoke<string>("fs_read_file_base64", { path });
        const img = await loadHtmlImage(dataUrl);
        imgRef.current = img;
        const next: MediaEditorImageState = {
          kind: "image",
          path,
          width: img.naturalWidth || img.width,
          height: img.naturalHeight || img.height,
          adjustments: { ...DEFAULT_ADJUSTMENTS },
          rotation: 0,
          flipH: false,
          flipV: false,
          crop: null,
          resizeWidth: null,
          vignette: 0,
          offset: { x: 0, y: 0 },
          strokes: [],
          texts: [],
          exposure: 0,
          temperature: 0,
          tint: 0,
          sharpen: 0,
          borderWidth: 0,
          borderColor: "#ffffff",
          cornerRadius: 0,
          shapes: [],
          redactions: [],
        };
        setDoc(next);
        setPathDraft(path);
        setEditorTab("adjust");
        setMsg(`Opened image ${next.width}x${next.height}.`);
        return next;
      }
      if (VIDEO_EXTS.includes(ext)) {
        imgRef.current = null;
        const meta = await probeVideo(path);
        const next: MediaEditorVideoState = {
          kind: "video",
          path,
          durationSecs: meta.durationSecs,
          width: meta.width,
          height: meta.height,
          trimStartSecs: 0,
          trimEndSecs: meta.durationSecs,
          currentSecs: 0,
          adjustments: { ...DEFAULT_ADJUSTMENTS },
          loop: false,
          volume: 1,
          offset: { x: 0, y: 0 },
          exportSpeed: defaultExportRef.current.speed,
          rotation: 0,
          flipH: false,
          flipV: false,
          captionText: "",
          captionEnabled: false,
          hasAudio: meta.hasAudio,
          fadeInSecs: 0,
          fadeOutSecs: 0,
          reverse: false,
          exportHeight: null,
          exportCrf: defaultExportRef.current.crf,
          muteAudio: false,
          crop: null,
          denoise: false,
          deinterlace: false,
          stabilize: false,
          normalizeAudio: false,
          audioVolumeDb: 0,
          loopCount: 1,
          boomerang: false,
        };
        setDoc(next);
        setPathDraft(path);
        setEditorTab("trim");
        setMsg(`Opened video (duration ${meta.durationSecs.toFixed(1)}s). Building filmstrip…`);
        // Real playback: load the file as a data URL when reasonably small
        // (file:// playback is blocked by webSecurity). Large files stay in
        // filmstrip/frame mode.
        try {
          const st = await invoke<{ size?: number }>("fs_stat", { path });
          const playable = ["mp4", "webm", "mov", "m4v"].includes(extOf(path));
          if (playable && typeof st?.size === "number" && st.size <= 150 * 1024 * 1024) {
            const dataUrl = await invoke<string>("fs_read_file_base64", { path });
            if (docRef.current?.path === path) setVideoSrc(dataUrl);
          } else if (playable) {
            setMsg(`Video is large (${st?.size ? `${Math.round((st.size / 1024 / 1024) * 10) / 10} MB` : "size unknown"}) — using filmstrip mode instead of inline playback.`);
          }
        } catch {
          /* playback unavailable: filmstrip mode below still works */
        }
        const strip = await buildFilmstrip(path, meta.durationSecs).catch(() => null);
        if (strip) setStripUrl(strip);
        const frame = await extractFrame(path, 0).catch(() => null);
        frameUrlRef.current = frame;
        setFrameUrl(frame);
        if (docRef.current?.path === path) setMsg("Video ready — drag on the filmstrip to scrub; set trim points and export.");
        return next;
      }
      throw new Error(`Unsupported file type ".${ext}" — open an image (${IMAGE_EXTS.join(", ")}) or video (${VIDEO_EXTS.join(", ")}).`);
    },
    [buildFilmstrip, bumpHist, extractFrame, probeVideo, setDoc],
  );

  const seekVideo = useCallback(
    async (secs: number) => {
      const cur = docRef.current;
      if (!cur || cur.kind !== "video") return;
      const t = clamp(secs, 0, Math.max(0, cur.durationSecs));
      setDoc({ ...cur, currentSecs: t });
      const el = videoRef.current;
      if (el && el.src) {
        try {
          el.currentTime = t;
        } catch {
          /* element not ready: filmstrip frame below still updates */
        }
        return;
      }
      const frame = await extractFrame(cur.path, t).catch(() => null);
      if (frame) {
        frameUrlRef.current = frame;
        setFrameUrl(frame);
      }
    },
    [extractFrame, setDoc],
  );

  const togglePlay = useCallback(() => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) void el.play().catch(() => undefined);
    else el.pause();
  }, []);

  /* ── Export funcs */
  const exportImageTo = useCallback(
    async (target: string, docToSave?: MediaEditorImageState): Promise<string> => {
      const cur = docToSave ?? (docRef.current?.kind === "image" ? docRef.current : null);
      const img = imgRef.current;
      if (!cur || !img) throw new Error("No image is open.");
      const canvas = renderImageCanvas(cur, img, { forExport: true, applyCrop: true });
      await invoke("fs_write_file_base64", { path: target, dataUrl: canvas.toDataURL("image/png") });
      return target;
    },
    [],
  );

  const exportVideoTrim = useCallback(
    async (docToSave?: MediaEditorVideoState): Promise<string> => {
      const cur = docToSave ?? (docRef.current?.kind === "video" ? docRef.current : null);
      if (!cur) throw new Error("No video is open.");
      const out = cur.path.replace(/\.[^.]+$/, ".trimmed.mp4");
      const start = cur.trimStartSecs;
      const dur = Math.max(0.1, cur.trimEndSecs - start);
      // Bake the editor's adjustments into the export: color (eq/hue/
      // desaturate/negate/boxblur), flips, rotation, caption, speed.
      // (Sepia has no widely-available ffmpeg filter — preview-only.)
      const va = cur.adjustments ?? DEFAULT_ADJUSTMENTS;
      const vfParts: string[] = [];
      if (va.brightness !== 100 || va.contrast !== 100 || va.saturation !== 100) {
        vfParts.push(
          `eq=brightness=${(((va.brightness ?? 100) - 100) / 100).toFixed(3)}:contrast=${((va.contrast ?? 100) / 100).toFixed(3)}:saturation=${((va.saturation ?? 100) / 100).toFixed(3)}`,
        );
      }
      if (va.hue) vfParts.push(`hue=${va.hue}`);
      if (va.grayscale && va.grayscale > 0) {
        vfParts.push(`hue=s=${(1 - clamp01(va.grayscale / 100)).toFixed(3)}`);
      }
      if ((va.invert ?? 0) >= 50) vfParts.push("negate");
      if (va.blur && va.blur > 0) vfParts.push(`boxblur=lr=${Math.max(1, Math.round(va.blur))}:lp=1`);
      if (cur.flipH) vfParts.push("hflip");
      if (cur.flipV) vfParts.push("vflip");
      const turns = Math.round((((cur.rotation ?? 0) % 360) + 360) % 360 / 90) % 4;
      for (let i = 0; i < turns; i++) vfParts.push("transpose=1");
      if (cur.captionEnabled && cur.captionText.trim()) {
        const esc = cur.captionText
          .trim()
          .replace(/\\/g, "\\\\")
          .replace(/:/g, "\\:")
          .replace(/'/g, "’")
          .replace(/%/g, "\\%");
        const fontPx = Math.max(14, Math.round((cur.height ?? 720) * 0.045));
        vfParts.push(`drawtext=text='${esc}':x=(w-text_w)/2:y=h-text_h-24:fontsize=${fontPx}`);
      }
      if (cur.crop) {
        const c = cur.crop;
        vfParts.push(
          `crop=iw*${c.width.toFixed(4)}:ih*${c.height.toFixed(4)}:iw*${c.x.toFixed(4)}:ih*${c.y.toFixed(4)}`,
        );
      }
      if (cur.denoise) vfParts.push("hqdn3d");
      if (cur.stabilize) vfParts.push("deshake");
      if (cur.deinterlace) vfParts.push("yadif");
      if (cur.exportHeight) vfParts.push(`scale=-2:${cur.exportHeight}`);
      const speed = cur.exportSpeed ?? 1;
      if (speed !== 1) vfParts.push(`setpts=PTS/${speed}`);
      if (cur.fadeInSecs > 0) vfParts.push(`fade=t=in:st=0:d=${cur.fadeInSecs}`);
      const effDur = dur / speed;
      if (cur.fadeOutSecs > 0) {
        vfParts.push(`fade=t=out:st=${Math.max(0, effDur - cur.fadeOutSecs).toFixed(2)}:d=${cur.fadeOutSecs}`);
      }
      if (cur.reverse) vfParts.push("reverse");
      const vf = vfParts.length ? `-vf ${shQuote(vfParts.join(","))} ` : "";
      const afParts: string[] = [];
      if (speed !== 1 && cur.hasAudio) afParts.push(`atempo=${speed}`);
      if (cur.fadeInSecs > 0 && cur.hasAudio) afParts.push(`afade=t=in:st=0:d=${cur.fadeInSecs}`);
      if (cur.fadeOutSecs > 0 && cur.hasAudio) {
        afParts.push(`afade=t=out:st=${Math.max(0, effDur - cur.fadeOutSecs).toFixed(2)}:d=${cur.fadeOutSecs}`);
      }
      if (cur.reverse && cur.hasAudio) afParts.push("areverse");
      if (cur.audioVolumeDb) afParts.push(`volume=${cur.audioVolumeDb}dB`);
      if (cur.normalizeAudio) afParts.push("loudnorm");
      const audioFilter = afParts.length ? `-filter:a ${shQuote(afParts.join(","))} ` : "";
      const audioOut = cur.muteAudio ? "-an " : "-c:a aac ";
      const res = await runShell(
        `ffmpeg -y -v error ${cur.loopCount > 1 ? `-stream_loop ${cur.loopCount - 1} ` : ""}-ss ${start} -i ${shQuote(cur.path)} -t ${dur} ${vf}${audioFilter}-c:v libx264 -preset veryfast -crf ${cur.exportCrf ?? 20} ${audioOut}-movflags +faststart ${shQuote(out)}`,
        900,
      );
      if (res.exitCode !== 0) {
        throw new Error(`ffmpeg trim failed: ${(res.stderr || res.stdout).slice(0, 800)}`);
      }
      if (cur.boomerang) {
        // Two-pass: append the reversed version of the freshly exported clip
        // (audio included when the clip has it) into a new file.
        const boomOut = cur.path.replace(/\.[^.]+$/, ".boomerang.mp4");
        const hasAudio = cur.hasAudio && !cur.muteAudio;
        const graph = hasAudio
          ? `[0:v]split[v][vr];[vr]reverse[rv];[v][rv]concat=n=2:v=1:a=0[vout];[0:a]asplit[a][ar];[ar]areverse[ra];[a][ra]concat=n=2:v=0:a=1[aout]`
          : `[0:v]split[v][vr];[vr]reverse[rv];[v][rv]concat=n=2:v=1:a=0[vout]`;
        const res2 = await runShell(
          `ffmpeg -y -v error -i ${shQuote(out)} -filter_complex ${shQuote(graph)} -map "[vout]" ${hasAudio ? '-map "[aout]" -c:a aac ' : ""}-c:v libx264 -preset veryfast -crf ${cur.exportCrf ?? 20} -movflags +faststart ${shQuote(boomOut)}`,
          900,
        );
        if (res2.exitCode !== 0) {
          throw new Error(`ffmpeg boomerang pass failed: ${(res2.stderr || res2.stdout).slice(0, 800)}`);
        }
        return boomOut;
      }
      return out;
    },
    [],
  );

  /** Export the trimmed range as an animated GIF. */
  const exportVideoGif = useCallback(async (): Promise<string> => {
    const cur = docRef.current?.kind === "video" ? docRef.current : null;
    if (!cur) throw new Error("No video is open.");
    const out = cur.path.replace(/\.[^.]+$/, ".gif");
    const dur = Math.max(0.1, cur.trimEndSecs - cur.trimStartSecs);
    const res = await runShell(
      `ffmpeg -y -v error -ss ${cur.trimStartSecs} -i ${shQuote(cur.path)} -t ${dur} -vf ${shQuote("fps=15,scale=480:-2")} -loop 0 ${shQuote(out)}`,
      600,
    );
    if (res.exitCode !== 0) throw new Error(`GIF export failed: ${(res.stderr || res.stdout).slice(0, 800)}`);
    return out;
  }, []);

  /** Extract the trimmed range's audio as an MP3. */
  const exportVideoAudio = useCallback(async (): Promise<string> => {
    const cur = docRef.current?.kind === "video" ? docRef.current : null;
    if (!cur) throw new Error("No video is open.");
    const out = cur.path.replace(/\.[^.]+$/, ".mp3");
    const dur = Math.max(0.1, cur.trimEndSecs - cur.trimStartSecs);
    const res = await runShell(
      `ffmpeg -y -v error -ss ${cur.trimStartSecs} -i ${shQuote(cur.path)} -t ${dur} -vn -c:a libmp3lame -q:a 2 ${shQuote(out)}`,
      600,
    );
    if (res.exitCode !== 0) throw new Error(`Audio extraction failed: ${(res.stderr || res.stdout).slice(0, 800)}`);
    return out;
  }, []);

  /** Extract the trimmed range's audio as lossless WAV. */
  const exportVideoWav = useCallback(async (): Promise<string> => {
    const cur = docRef.current?.kind === "video" ? docRef.current : null;
    if (!cur) throw new Error("No video is open.");
    const out = cur.path.replace(/\.[^.]+$/, ".wav");
    const dur = Math.max(0.1, cur.trimEndSecs - cur.trimStartSecs);
    const res = await runShell(
      `ffmpeg -y -v error -ss ${cur.trimStartSecs} -i ${shQuote(cur.path)} -t ${dur} -vn -c:a pcm_s16le ${shQuote(out)}`,
      600,
    );
    if (res.exitCode !== 0) throw new Error(`WAV extraction failed: ${(res.stderr || res.stdout).slice(0, 800)}`);
    return out;
  }, []);

  /** Export a 5x4 contact sheet of the trimmed range. */
  const exportVideoStoryboard = useCallback(async (): Promise<string> => {
    const cur = docRef.current?.kind === "video" ? docRef.current : null;
    if (!cur) throw new Error("No video is open.");
    const out = cur.path.replace(/\.[^.]+$/, ".storyboard.jpg");
    const dur = Math.max(0.5, cur.trimEndSecs - cur.trimStartSecs);
    const fps = Math.max(0.02, 20 / dur);
    const res = await runShell(
      `ffmpeg -y -v error -ss ${cur.trimStartSecs} -i ${shQuote(cur.path)} -t ${dur} -vf ${shQuote(`fps=${fps.toFixed(4)},scale=320:-1,tile=5x4:padding=4:margin=4`)} -frames:v 1 ${shQuote(out)}`,
      300,
    );
    if (res.exitCode !== 0) throw new Error(`Storyboard export failed: ${(res.stderr || res.stdout).slice(0, 800)}`);
    return out;
  }, []);

  /** Save the frame at the playhead as a JPEG next to the video. */
  const extractFrameToFile = useCallback(
    async (docToSave?: MediaEditorVideoState): Promise<string> => {
      const cur = docToSave ?? (docRef.current?.kind === "video" ? docRef.current : null);
      if (!cur) throw new Error("No video is open.");
      const t = cur.currentSecs;
      const out = cur.path.replace(/\.[^.]+$/, `-frame-${String(t.toFixed(2)).replace(".", "_")}s.jpg`);
      const el = videoRef.current;
      if (el && el.readyState >= 2 && el.videoWidth > 0) {
        if (Math.abs(el.currentTime - t) > 0.01) {
          await new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, 800);
            el.addEventListener("seeked", () => { clearTimeout(timer); resolve(); }, { once: true });
            try { el.currentTime = t; } catch { clearTimeout(timer); resolve(); }
          });
        }
        const c = document.createElement("canvas");
        c.width = el.videoWidth;
        c.height = el.videoHeight;
        c.getContext("2d")?.drawImage(el, 0, 0);
        await invoke("fs_write_file_base64", { path: out, dataUrl: c.toDataURL("image/jpeg", 0.9) });
        return out;
      }
      const dataUrl = await extractFrame(cur.path, t);
      if (!dataUrl) throw new Error(`Could not extract a frame at ${t.toFixed(2)}s.`);
      await invoke("fs_write_file_base64", { path: out, dataUrl });
      return out;
    },
    [extractFrame],
  );

  // Keep the <video> element's loop/volume in sync with editor state
  // (manual controls and agent ops both write to the doc).
  useEffect(() => {
    const el = videoRef.current;
    const cur = docRef.current;
    if (!el || !cur || cur.kind !== "video") return;
    el.loop = cur.loop;
    el.volume = clamp01(cur.volume ?? 1);
  }, [doc]);

  const exportFile = useCallback(async (): Promise<string> => {
    const cur = docRef.current;
    if (!cur) throw new Error("Nothing is open in the media editor.");
    if (cur.kind === "image") {
      const ext = extOf(cur.path) || "png";
      const target = cur.path.replace(/\.[^.]+$/, `.edited.${ext === "svg" || ext === "bmp" || ext === "avif" ? "png" : ext}`);
      return exportImageTo(target, cur);
    }
    return exportVideoTrim(cur);
  }, [exportImageTo, exportVideoTrim]);

  //default values that are in place when an image is loaded in for the first time
  const applyOps = useCallback(
    async (ops: MediaEditorOps): Promise<{ state: MediaEditorState; exportedPath?: string }> => {
      const cur = docRef.current;
      if (!cur) throw new Error("No media is open in the editor. Open a file first (media_editor_open).");
      if (ops.undo) {
        undo();
        return { state: docRef.current ?? cur };
      }
      pushHistory();
      let next: MediaEditorState;
      if (ops.reset) {
        next =
          cur.kind === "image"
            ? {
                ...cur,
                adjustments: { ...DEFAULT_ADJUSTMENTS },
                rotation: 0,
                flipH: false,
                flipV: false,
                crop: null,
                resizeWidth: null,
                vignette: 0,
                offset: { x: 0, y: 0 },
                strokes: [],
                texts: [],
                exposure: 0,
                temperature: 0,
                tint: 0,
                sharpen: 0,
                borderWidth: 0,
                borderColor: "#ffffff",
                cornerRadius: 0,
                shapes: [],
                redactions: [],
              }
            : {
                ...cur,
                trimStartSecs: 0,
                trimEndSecs: cur.durationSecs,
                currentSecs: 0,
                adjustments: { ...DEFAULT_ADJUSTMENTS },
                loop: false,
                volume: 1,
                offset: { x: 0, y: 0 },
                exportSpeed: defaultExportRef.current.speed,
                rotation: 0,
                flipH: false,
                flipV: false,
                captionText: "",
                captionEnabled: false,
                fadeInSecs: 0,
                fadeOutSecs: 0,
                reverse: false,
                exportHeight: null,
                exportCrf: defaultExportRef.current.crf,
                muteAudio: false,
                crop: null,
                denoise: false,
                deinterlace: false,
                stabilize: false,
                normalizeAudio: false,
                audioVolumeDb: 0,
                loopCount: 1,
                boomerang: false,
              };
      } else if (cur.kind === "image") {
        const a: ImageAdjustments = { ...cur.adjustments };
        if (ops.adjustments) {
          if (typeof ops.adjustments.brightness === "number") a.brightness = clamp(ops.adjustments.brightness, 0, 300);
          if (typeof ops.adjustments.contrast === "number") a.contrast = clamp(ops.adjustments.contrast, 0, 300);
          if (typeof ops.adjustments.saturation === "number") a.saturation = clamp(ops.adjustments.saturation, 0, 300);
          if (typeof ops.adjustments.blur === "number") a.blur = clamp(ops.adjustments.blur, 0, 50);
          if (typeof ops.adjustments.grayscale === "number") a.grayscale = clamp(ops.adjustments.grayscale, 0, 100);
          if (typeof ops.adjustments.hue === "number") a.hue = clamp(ops.adjustments.hue, -360, 360);
          if (typeof ops.adjustments.sepia === "number") a.sepia = clamp(ops.adjustments.sepia, 0, 100);
          if (typeof ops.adjustments.invert === "number") a.invert = clamp(ops.adjustments.invert, 0, 100);
        }
        const rotation =
          typeof ops.rotation === "number"
            ? (((Math.round(ops.rotation / 90) * 90) % 360) + 360) % 360
            : cur.rotation;
        const crop =
          ops.crop === undefined
            ? cur.crop
            : ops.crop === null
              ? null
              : {
                  x: clamp01(ops.crop.x),
                  y: clamp01(ops.crop.y),
                  width: clamp01(ops.crop.width),
                  height: clamp01(ops.crop.height),
                };
        const texts = [...cur.texts];
        if (ops.addText?.text) {
          texts.push({
            text: ops.addText.text,
            x: clamp01(ops.addText.x),
            y: clamp01(ops.addText.y),
            size: clamp(ops.addText.size || 0.06, 0.005, 1),
            color: ops.addText.color || "#ffffff",
          });
        }
        const strokes = [...cur.strokes];
        if (ops.addStroke && ops.addStroke.points.length > 0) {
          strokes.push({
            color: ops.addStroke.color || "#ff3b30",
            size: clamp(ops.addStroke.size || 0.012, 0.001, 0.5),
            points: ops.addStroke.points.map((p) => ({ x: clamp01(p.x), y: clamp01(p.y) })),
            erase: ops.addStroke.erase === true,
            opacity:
              typeof ops.addStroke.opacity === "number" ? clamp01(ops.addStroke.opacity) : undefined,
          });
        }
        next = {
          ...cur,
          adjustments: a,
          rotation,
          flipH: typeof ops.flipH === "boolean" ? ops.flipH : cur.flipH,
          flipV: typeof ops.flipV === "boolean" ? ops.flipV : cur.flipV,
          crop: crop && (crop.width <= 0.005 || crop.height <= 0.005) ? null : crop,
          resizeWidth:
            ops.resizeWidth === undefined
              ? cur.resizeWidth
              : ops.resizeWidth === null
                ? null
                : clamp(Math.round(ops.resizeWidth), 16, 16000),
          vignette: typeof ops.vignette === "number" ? clamp(ops.vignette, 0, 100) : cur.vignette,
          offset: ops.offset
            ? { x: clamp(ops.offset.x, -2400, 2400), y: clamp(ops.offset.y, -2400, 2400) }
            : cur.offset,
          strokes: ops.clearStrokes ? [] : strokes,
          texts:
            ops.clearTexts
              ? []
              : typeof ops.deleteTextIndex === "number"
                ? texts.filter((_, i) => i !== ops.deleteTextIndex)
                : texts,
          exposure: typeof ops.exposure === "number" ? clamp(ops.exposure, -3, 3) : cur.exposure,
          temperature:
            typeof ops.temperature === "number" ? clamp(ops.temperature, -100, 100) : cur.temperature,
          tint: typeof ops.tint === "number" ? clamp(ops.tint, -100, 100) : cur.tint,
          sharpen: typeof ops.sharpen === "number" ? clamp(ops.sharpen, 0, 5) : cur.sharpen,
          borderWidth:
            typeof ops.borderWidth === "number" ? clamp(ops.borderWidth, 0, 0.25) : cur.borderWidth,
          borderColor: typeof ops.borderColor === "string" ? ops.borderColor : cur.borderColor,
          cornerRadius:
            typeof ops.cornerRadius === "number" ? clamp(ops.cornerRadius, 0, 0.5) : cur.cornerRadius,
          shapes: ops.clearShapes
            ? []
            : typeof ops.deleteShapeIndex === "number"
              ? (cur.shapes ?? []).filter((_, i) => i !== ops.deleteShapeIndex)
              : ops.addShape
                ? [
                    ...(cur.shapes ?? []),
                    {
                      type: ops.addShape.type,
                      color: ops.addShape.color || "#ff3b30",
                      size: clamp(ops.addShape.size || 0.006, 0.001, 0.2),
                      filled: ops.addShape.filled === true,
                      x1: clamp01(ops.addShape.x1),
                      y1: clamp01(ops.addShape.y1),
                      x2: clamp01(ops.addShape.x2),
                      y2: clamp01(ops.addShape.y2),
                    },
                  ]
                : cur.shapes,
          redactions: ops.clearRedactions
            ? []
            : ops.addRedaction
              ? [
                  ...(cur.redactions ?? []),
                  {
                    x: clamp01(ops.addRedaction.x),
                    y: clamp01(ops.addRedaction.y),
                    width: clamp01(ops.addRedaction.width),
                    height: clamp01(ops.addRedaction.height),
                    block: clamp(ops.addRedaction.block ?? 14, 2, 100),
                  },
                ]
              : cur.redactions,
        };
      } else {
        const va: ImageAdjustments = { ...(cur.adjustments ?? DEFAULT_ADJUSTMENTS) };
        if (ops.adjustments) {
          if (typeof ops.adjustments.brightness === "number") va.brightness = clamp(ops.adjustments.brightness, 0, 300);
          if (typeof ops.adjustments.contrast === "number") va.contrast = clamp(ops.adjustments.contrast, 0, 300);
          if (typeof ops.adjustments.saturation === "number") va.saturation = clamp(ops.adjustments.saturation, 0, 300);
          if (typeof ops.adjustments.hue === "number") va.hue = clamp(ops.adjustments.hue, -360, 360);
          if (typeof ops.adjustments.sepia === "number") va.sepia = clamp(ops.adjustments.sepia, 0, 100);
          if (typeof ops.adjustments.invert === "number") va.invert = clamp(ops.adjustments.invert, 0, 100);
          if (typeof ops.adjustments.grayscale === "number") va.grayscale = clamp(ops.adjustments.grayscale, 0, 100);
          if (typeof ops.adjustments.blur === "number") va.blur = clamp(ops.adjustments.blur, 0, 50);
        }
        const trimStart =
          typeof ops.trimStartSecs === "number" ? clamp(ops.trimStartSecs, 0, cur.durationSecs) : cur.trimStartSecs;
        const trimEnd =
          typeof ops.trimEndSecs === "number" ? clamp(ops.trimEndSecs, 0, cur.durationSecs) : cur.trimEndSecs;
        next = {
          ...cur,
          adjustments: va,
          trimStartSecs: Math.min(trimStart, trimEnd),
          trimEndSecs: Math.max(trimStart, trimEnd),
          currentSecs: typeof ops.seekSecs === "number" ? clamp(ops.seekSecs, 0, cur.durationSecs) : cur.currentSecs,
          loop: typeof ops.loop === "boolean" ? ops.loop : cur.loop,
          volume: typeof ops.volume === "number" ? clamp01(ops.volume) : cur.volume,
          exportSpeed:
            typeof ops.exportSpeed === "number" ? clamp(ops.exportSpeed, 0.5, 2) : cur.exportSpeed,
          rotation:
            typeof ops.rotation === "number"
              ? (((Math.round(ops.rotation / 90) * 90) % 360) + 360) % 360
              : cur.rotation,
          flipH: typeof ops.flipH === "boolean" ? ops.flipH : cur.flipH,
          flipV: typeof ops.flipV === "boolean" ? ops.flipV : cur.flipV,
          captionText: typeof ops.captionText === "string" ? ops.captionText : cur.captionText,
          captionEnabled:
            typeof ops.captionEnabled === "boolean" ? ops.captionEnabled : cur.captionEnabled,
          offset: ops.offset
            ? { x: clamp(ops.offset.x, -2400, 2400), y: clamp(ops.offset.y, -2400, 2400) }
            : cur.offset,
          fadeInSecs:
            typeof ops.fadeInSecs === "number" ? clamp(ops.fadeInSecs, 0, cur.durationSecs / 2) : cur.fadeInSecs,
          fadeOutSecs:
            typeof ops.fadeOutSecs === "number" ? clamp(ops.fadeOutSecs, 0, cur.durationSecs / 2) : cur.fadeOutSecs,
          reverse: typeof ops.reverse === "boolean" ? ops.reverse : cur.reverse,
          exportHeight:
            ops.exportHeight === undefined
              ? cur.exportHeight
              : ops.exportHeight === null
                ? null
                : clamp(Math.round(ops.exportHeight), 64, 4320),
          exportCrf: typeof ops.exportCrf === "number" ? clamp(Math.round(ops.exportCrf), 0, 51) : cur.exportCrf,
          crop:
            ops.videoCrop === undefined
              ? cur.crop
              : ops.videoCrop === null
                ? null
                : {
                    x: clamp01(ops.videoCrop.x),
                    y: clamp01(ops.videoCrop.y),
                    width: clamp01(ops.videoCrop.width),
                    height: clamp01(ops.videoCrop.height),
                  },
          denoise: typeof ops.denoise === "boolean" ? ops.denoise : cur.denoise,
          deinterlace: typeof ops.deinterlace === "boolean" ? ops.deinterlace : cur.deinterlace,
          stabilize: typeof ops.stabilize === "boolean" ? ops.stabilize : cur.stabilize,
          normalizeAudio:
            typeof ops.normalizeAudio === "boolean" ? ops.normalizeAudio : cur.normalizeAudio,
          audioVolumeDb:
            typeof ops.audioVolumeDb === "number" ? clamp(ops.audioVolumeDb, -20, 20) : cur.audioVolumeDb,
          loopCount:
            typeof ops.loopCount === "number" ? clamp(Math.round(ops.loopCount), 1, 5) : cur.loopCount,
          boomerang: typeof ops.boomerang === "boolean" ? ops.boomerang : cur.boomerang,
          muteAudio: typeof ops.muteAudio === "boolean" ? ops.muteAudio : cur.muteAudio,
        };
      }
      setDoc(next);
      let exportedPath: string | undefined;
      if (next.kind === "video" && typeof ops.seekSecs === "number") {
        await seekVideo(next.currentSecs);
      }
      if (ops.extractFrame && next.kind === "video") {
        exportedPath = await extractFrameToFile(next);
      }
      if (ops.exportStoryboard && next.kind === "video") {
        exportedPath = await exportVideoStoryboard();
      }
      if (ops.exportFile) {
        exportedPath = (await exportFile()) ?? exportedPath;
      }
      return { state: next, exportedPath };
    },
    [exportFile, extractFrameToFile, exportVideoStoryboard, pushHistory, seekVideo, setDoc, undo],
  );

  const snapshotDataUrl = useCallback(async (): Promise<string | null> => {
    const cur = docRef.current;
    if (!cur) return null;
    if (cur.kind === "video") {
      // Prefer capturing the live <video> element (always current, no
      // ffmpeg round-trip); fall back to the extracted ffmpeg frame.
      const el = videoRef.current;
      if (el && el.readyState >= 2 && el.videoWidth > 0) {
        const s = Math.min(1, 1600 / Math.max(el.videoWidth, el.videoHeight));
        const c = document.createElement("canvas");
        c.width = Math.round(el.videoWidth * s);
        c.height = Math.round(el.videoHeight * s);
        c.getContext("2d")?.drawImage(el, 0, 0, c.width, c.height);
        return c.toDataURL("image/jpeg", 0.85);
      }
      return frameUrlRef.current;
    }
    const img = imgRef.current;
    if (!img) return null;
    const canvas = renderImageCanvas(cur, img, { forExport: true, applyCrop: true });
    const maxSide = Math.max(canvas.width, canvas.height);
    if (maxSide > 1600) {
      const s = 1600 / maxSide;
      const small = document.createElement("canvas");
      small.width = Math.round(canvas.width * s);
      small.height = Math.round(canvas.height * s);
      small.getContext("2d")?.drawImage(canvas, 0, 0, small.width, small.height);
      return small.toDataURL("image/jpeg", 0.85);
    }
    return canvas.toDataURL("image/jpeg", 0.85);
  }, []);

  /* ── Register with the agent bridge */
  useEffect(() => {
    const api: MediaEditorApi = {
      open: (path) => openPath(path),
      getState: () => docRef.current,
      snapshotDataUrl,
      applyOps,
      exportFile,
    };
    registerMediaEditorApi(api);
    const pending = consumePendingMediaPath();
    if (pending) {
      // Async file load (status goes through setMsg inside openPath).
      // eslint-disable-next-line react-hooks/set-state-in-effect
      void openPath(pending).catch((e) => setMsg(e instanceof Error ? e.message : String(e)));
    }
    const unsub = subscribeMediaEditorOpen((path) => {
      void openPath(path).catch((e) => setMsg(e instanceof Error ? e.message : String(e)));
    });
    return () => {
      registerMediaEditorApi(null);
      unsub();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ── Pointer editing (image)*/
  const fracFromEvent = (e: React.PointerEvent): { x: number; y: number } | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    return {
      x: clamp01((e.clientX - rect.left) / rect.width),
      y: clamp01((e.clientY - rect.top) / rect.height),
    };
  };

  /* ── Pan by offset (drag the media itself around its stage) ──────── */
  const beginPan = (e: React.PointerEvent) => {
    const cur = docRef.current;
    if (!cur) return;
    dragRef.current = {
      kind: "pan",
      startX: e.clientX,
      startY: e.clientY,
      ox: cur.offset.x,
      oy: cur.offset.y,
    };
    setIsPanning(true);
  };

  const updatePan = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    const cur = docRef.current;
    if (drag?.kind !== "pan" || !cur) return;
    setDoc({
      ...cur,
      offset: {
        x: clamp(drag.ox + (e.clientX - drag.startX), -2400, 2400),
        y: clamp(drag.oy + (e.clientY - drag.startY), -2400, 2400),
      },
    });
  };

  const endPan = () => {
    if (dragRef.current?.kind === "pan") {
      dragRef.current = null;
      setIsPanning(false);
    }
  };

  const resetOffset = () => {
    const cur = docRef.current;
    if (!cur) return;
    pushHistory();
    setDoc({ ...cur, offset: { x: 0, y: 0 } });
  };

  const onCanvasPointerDown = (e: React.PointerEvent) => {
    const cur = docRef.current;
    if (!cur || cur.kind !== "image") return;
    const p = fracFromEvent(e);
    if (!p) return;
    try {
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* synthetic/non-primary pointer: drag tracking still works via bubbling */
    }
    if (mode === "pan") {
      e.stopPropagation();
      beginPan(e);
      return;
    }
    if (mode === "pick") {
      const img = imgRef.current;
      const canvas = canvasRef.current;
      if (img && canvas) {
        const rendered = renderImageCanvas(cur, img, { applyCrop: false });
        const px = clamp(Math.round(p.x * (rendered.width - 1)), 0, rendered.width - 1);
        const py = clamp(Math.round(p.y * (rendered.height - 1)), 0, rendered.height - 1);
        const data = rendered.getContext("2d")?.getImageData(px, py, 1, 1).data;
        if (data) {
          const hex = `#${[data[0], data[1], data[2]].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
          setBrushColor(hex);
          setMsg(`Picked color ${hex} — brush updated.`);
          setMode("brush");
        }
      }
      return;
    }
    if (mode === "crop") {
      dragRef.current = { kind: "crop", start: p };
      setPreviewCrop({ x: p.x, y: p.y, width: 0, height: 0 });
    } else if (mode === "brush") {
      pushHistory();
      dragRef.current = {
        kind: "brush",
        stroke: { color: brushColor, size: brushSize, points: [p], erase: eraseMode, opacity: brushOpacity },
      };
    } else {
      // move: grab a text overlay if close enough, otherwise pan the
      // image itself around the stage (canvas-style dragging).
      const idx = cur.texts.findIndex((t) => Math.hypot(t.x - p.x, t.y - p.y) < 0.08);
      if (idx >= 0) {
        pushHistory();
        dragRef.current = { kind: "text", index: idx, dx: p.x - cur.texts[idx].x, dy: p.y - cur.texts[idx].y };
      } else {
        beginPan(e);
      }
    }
  };

  const onCanvasPointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (drag?.kind === "pan") {
      updatePan(e);
      return;
    }
    const cur = docRef.current;
    if (!drag || !cur || cur.kind !== "image") return;
    const p = fracFromEvent(e);
    if (!p) return;
    if (drag.kind === "crop") {
      const { start } = drag;
      setPreviewCrop({
        x: Math.min(start.x, p.x),
        y: Math.min(start.y, p.y),
        width: Math.abs(p.x - start.x),
        height: Math.abs(p.y - start.y),
      });
    } else if (drag.kind === "brush") {
      drag.stroke.points.push(p);
      // Replace the in-progress stroke instead of appending a new entry on
      // every move (that made one drag dozens of undo steps).
      const strokes = [...cur.strokes];
      if (strokes.length > 0) strokes[strokes.length - 1] = { ...drag.stroke, points: [...drag.stroke.points] };
      else strokes.push(drag.stroke);
      setDoc({ ...cur, strokes });
    } else if (drag.kind === "text") {
      const texts = cur.texts.map((t, i) =>
        i === drag.index ? { ...t, x: clamp01(p.x - drag.dx), y: clamp01(p.y - drag.dy) } : t,
      );
      setDoc({ ...cur, texts });
    }
  };

  const onCanvasPointerUp = () => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (drag?.kind === "pan") setIsPanning(false);
    const cur = docRef.current;
    if (!drag || !cur || cur.kind !== "image") return;
    if (drag.kind === "crop") {
      const crop = previewCrop;
      setPreviewCrop(null);
      if (crop && crop.width > 0.01 && crop.height > 0.01) {
        pushHistory();
        setDoc({ ...cur, crop });
      }
    }
    // brush/text already mutated doc live; history was pushed on pointerdown.
  };

  /* ── Manual actions */
  const openKind = async (kind: "image" | "video") => {
    const paths = await openDialog({
      title: kind === "image" ? "Open image in editor" : "Open video in editor",
      multiple: false,
      filters: [
        {
          name: kind === "image" ? "Images" : "Videos",
          extensions: kind === "image" ? IMAGE_EXTS : VIDEO_EXTS,
        },
      ],
    });
    if (paths[0]) {
      setPathDraft(paths[0]);
      void runOpen(paths[0]);
    }
  };
//  already has a similar implementation inside the editor anyways so ts
//  lowk useless but imma keep it for later uses
//ok i lied its needed
  // const manualOpen = async () => {
  //   const paths = await openDialog({
  //     title: "Open media in editor",
  //     multiple: false,
  //     filters: [
  //       { name: "Media", extensions: [...IMAGE_EXTS, ...VIDEO_EXTS] },
  //       { name: "All files", extensions: ["*"] },
  //     ],
  //   });
  //   if (paths[0]) {
  //     setPathDraft(paths[0]);
  //     void runOpen(paths[0]);
  //   }
  // };

  const runOpen = async (path: string) => {
    setBusy(true);
    try {
      await openPath(path);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const adjust = (patch: Partial<ImageAdjustments>, commitHistory: boolean) => {
    const cur = docRef.current;
    if (!cur || cur.kind !== "image") return;
    if (commitHistory) pushHistory();
    setDoc({ ...cur, adjustments: { ...cur.adjustments, ...patch } });
  };

  const act = (fn: (cur: MediaEditorImageState) => MediaEditorImageState) => {
    const cur = docRef.current;
    if (!cur || cur.kind !== "image") return;
    pushHistory();
    setDoc(fn(cur));
  };

  const commitStart = () => {
    sliderSnap.current = JSON.stringify(docRef.current);
  };
  const commitEnd = () => {
    if (sliderSnap.current) {
      historyRef.current.push(sliderSnap.current);
      sliderSnap.current = null;
      bumpHist();
    }
  };
  const patchImage = (patch: Partial<MediaEditorImageState>) => {
    const cur = docRef.current;
    if (cur?.kind === "image") setDoc({ ...cur, ...patch });
  };

  const saveImage = useCallback(
    async (overwrite: boolean) => {
      const cur = docRef.current;
      if (!cur || cur.kind !== "image") return;
      setBusy(true);
      try {
        let target = cur.path;
        if (!overwrite) {
          const chosen = await saveDialog({
            title: "Save edited image",
            defaultPath: cur.path.replace(/\.[^.]+$/, ".edited.png"),
          });
          if (!chosen) return;
          target = chosen;
        }
        const saved = await exportImageTo(target, cur);
        setMsg(`Saved to ${saved}`);
      } catch (e) {
        setMsg(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
    },
    [exportImageTo],
  );

  const saveVideo = useCallback(async () => {
    setBusy(true);
    try {
      const out = await exportVideoTrim();
      setMsg(`Exported trim to ${out}`);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [exportVideoTrim]);

  const addTextManual = () => {
    const cur = docRef.current;
    if (!cur || cur.kind !== "image" || !textDraft.trim()) return;
    pushHistory();
    setDoc({
      ...cur,
      texts: [...cur.texts, { text: textDraft.trim(), x: 0.5, y: 0.5, size: 0.06, color: brushColor }],
    });
    setTextDraft("");
  };


  // Editor shortcuts (ignored while typing in inputs): Ctrl+Z/Y undo/redo,
  // Ctrl+S save/export, Space play-pause, arrows seek/nudge, V/H/C/B/I tools.
  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const editable =
        !!target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      if (mod && key === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && key === "y") {
        e.preventDefault();
        redo();
        return;
      }
      if (mod && key === "s") {
        e.preventDefault();
        const cur = docRef.current;
        if (cur?.kind === "image") void saveImage(true);
        else if (cur?.kind === "video") void saveVideo();
        return;
      }
      if (editable || mod) return;
      if (typeof target?.getAttribute === "function" && target.getAttribute("role") === "separator") return;
      const cur = docRef.current;
      if (!cur) return;
      if (cur.kind === "video") {
        if (e.key === " ") {
          e.preventDefault();
          togglePlay();
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          void seekVideo(cur.currentSecs - (e.shiftKey ? 1 / 30 : 1));
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          void seekVideo(cur.currentSecs + (e.shiftKey ? 1 / 30 : 1));
        }
        return;
      }
      switch (key) {
        case "v":
          setMode("move");
          break;
        case "h":
          setMode("pan");
          break;
        case "c":
          setMode("crop");
          break;
        case "b":
          setMode("brush");
          break;
        case "i":
          setMode("pick");
          break;
        case "arrowleft":
          e.preventDefault();
          setDoc({ ...cur, offset: { x: cur.offset.x - 10, y: cur.offset.y } });
          break;
        case "arrowright":
          e.preventDefault();
          setDoc({ ...cur, offset: { x: cur.offset.x + 10, y: cur.offset.y } });
          break;
        case "arrowup":
          e.preventDefault();
          setDoc({ ...cur, offset: { x: cur.offset.x, y: cur.offset.y - 10 } });
          break;
        case "arrowdown":
          e.preventDefault();
          setDoc({ ...cur, offset: { x: cur.offset.x, y: cur.offset.y + 10 } });
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visible, undo, redo, seekVideo, saveImage, saveVideo, togglePlay, setDoc]);

  const runExport = async (label: string, fn: () => Promise<string>) => {
    setBusy(true);
    try {
      setMsg(`${label} saved to ${await fn()}`);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const img = doc?.kind === "image" ? doc : null;
  const vid = doc?.kind === "video" ? doc : null;

  /* ── Menu bar (VS Code-style dropdowns) ───────────────────────────── */
  const fileMenu: EditorMenuItem[] = [
    // { label: "Open media", action: () => void manualOpen() },
    { label: "Open images", action: () => void openKind("image") },
    { label: "Open Videos", action: () => void openKind("video") },
    { label: "Input Path", action: () => setPathOpen(true) },
    { separator: true },
    ...(img
      ? [
          { label: "Save", action: () => void saveImage(true), disabled: busy },
          { label: "Save as…", action: () => void saveImage(false), disabled: busy },
        ]
      : []),
    ...(vid
      ? [
          { label: "Export trim", action: () => void saveVideo(), disabled: busy },
          { label: "Export GIF", action: () => void runExport("GIF", exportVideoGif), disabled: busy },
          { label: "Extract MP3", action: () => void runExport("MP3", exportVideoAudio), disabled: busy || !vid.hasAudio },
          { label: "Extract WAV", action: () => void runExport("WAV", exportVideoWav), disabled: busy || !vid.hasAudio },
          { label: "Save frame", action: () => void runExport("Frame", () => extractFrameToFile(vid)), disabled: busy },
          { label: "Export storyboard", action: () => void runExport("Storyboard", exportVideoStoryboard), disabled: busy },
        ]
      : []),
    { separator: true },
    {
      label: "Close media",
      action: () => {
        setVideoSrc(null);
        setFrameUrl(null);
        setStripUrl(null);
        setDoc(null);
        setMsg("");
      },
      disabled: !doc,
    },
  ];
  const editMenu: EditorMenuItem[] = [
    { label: "Undo", action: () => undo(), disabled: histLen === 0 },
    { label: "Redo", action: () => redo(), disabled: redoLen === 0 },
    { separator: true },
    ...(img
      ? [
          {
            label: "Clear brush & text",
            action: () => act((c) => ({ ...c, strokes: [], texts: [] })),
          },
          { label: "Clear shapes", action: () => act((c) => ({ ...c, shapes: [] })) },
          { label: "Clear redactions", action: () => act((c) => ({ ...c, redactions: [] })) },
          {
            label: "Reset all",
            action: () =>
              act((c) => ({
                ...c,
                adjustments: { ...DEFAULT_ADJUSTMENTS },
                exposure: 0,
                temperature: 0,
                tint: 0,
                sharpen: 0,
                vignette: 0,
                rotation: 0,
                flipH: false,
                flipV: false,
                crop: null,
                resizeWidth: null,
                borderWidth: 0,
                cornerRadius: 0,
                strokes: [],
                texts: [],
                shapes: [],
                redactions: [],
              })),
          },
        ]
      : vid
        ? [
            { label: "Trim: full range", action: () => setDoc({ ...vid, trimStartSecs: 0, trimEndSecs: vid.durationSecs }) },
            { label: "Reset color", action: () => setDoc({ ...vid, adjustments: { ...DEFAULT_ADJUSTMENTS } }) },
          ]
        : []),
  ];
  const viewMenu: EditorMenuItem[] = [
    ...(img
      ? [
          { label: "Zoom: fit", action: () => setZoomPct(null) },
          { label: "Zoom: 100%", action: () => setZoomPct(100) },
          { label: "Zoom: 200%", action: () => setZoomPct(200) },
          { separator: true },
          { label: compare ? "Compare: on (original)" : "Compare: original", action: () => setCompare((v) => !v) },
        ]
      : []),
    { label: "Re-center media", action: resetOffset },
    {
      label: sidebarHidden ? "Show sidebar" : "Hide sidebar",
      action: () => setSidebarHidden((v) => !v),
    },
  ];
  const aiMenu: EditorMenuItem[] = [
    { label: "AI edit…", action: () => setEditorTab("ai") },
  ];
  const vidAdj = vid?.adjustments ?? DEFAULT_ADJUSTMENTS;
  const videoCssFilter = `brightness(${vidAdj.brightness}%) contrast(${vidAdj.contrast}%) saturate(${vidAdj.saturation}%) hue-rotate(${vidAdj.hue}deg) sepia(${vidAdj.sepia}%) grayscale(${vidAdj.grayscale}%) invert(${vidAdj.invert}%) blur(${vidAdj.blur}px)`;

  // In-editor navbar tabs ARE the editor's hierarchy: they select the tool
  // mode and filter the sidebar to that tab's controls (see the `contents`/
  // `hidden` wrappers around each sidebar group).
  const navTabs: Array<{ id: string; label: string; mode?: ToolMode }> = img
    ? [
        { id: "adjust", label: "Adjust", mode: "move" },
        { id: "crop", label: "Crop", mode: "crop" },
        { id: "draw", label: "Draw", mode: "brush" },
        { id: "shape", label: "Shape", mode: "move" },
        { id: "redact", label: "Redact", mode: "move" },
        { id: "frame", label: "Frame", mode: "move" },
        { id: "ai", label: "AI", mode: "move" },
      ]
    : vid
      ? [
          { id: "trim", label: "Trim" },
          { id: "color", label: "Color" },
          { id: "effects", label: "Effects" },
          { id: "export", label: "Export" },
        ]
      : [];
  const activeTab = navTabs.some((t) => t.id === editorTab) ? editorTab : navTabs[0]?.id;
  const gotoTab = (tab: { id: string; mode?: ToolMode }) => {
    setEditorTab(tab.id);
    if (tab.mode) setMode(tab.mode);
  };
  /** Shown when this sidebar group belongs to the selected tab. */
  const groupClass = (tab: string) => (editorTab === tab ? "contents" : "hidden");

  // Defined after navTabs/gotoTab so the menu can reference them.
  const toolsMenu: EditorMenuItem[] = navTabs.map((tab) => ({
    label: activeTab === tab.id ? `${tab.label} ✓` : tab.label,
    action: () => gotoTab(tab),
  }));
  const videoMenu: EditorMenuItem[] = vid
    ? [
        { label: playing ? "Pause" : "Play", action: () => togglePlay() },
        { label: "Step −1s", action: () => void seekVideo(vid.currentSecs - 1) },
        { label: "Step +1s", action: () => void seekVideo(vid.currentSecs + 1) },
        { label: "Frame −1", action: () => void seekVideo(vid.currentSecs - 1 / 30) },
        { label: "Frame +1", action: () => void seekVideo(vid.currentSecs + 1 / 30) },
        { label: "Go to start", action: () => void seekVideo(0) },
        { separator: true },
        { label: vid.loop ? "Loop: on" : "Loop: off", action: () => setDoc({ ...vid, loop: !vid.loop }) },
        { label: muted ? "Sound: muted" : "Sound: on", action: () => setMuted((v) => !v) },
        ...([0.5, 1, 1.5, 2] as const).map((r) => ({
          label: `Speed: ${r}×${rate === r ? " ✓" : ""}`,
          action: () => {
            setRate(r);
            if (videoRef.current) videoRef.current.playbackRate = r;
          },
        })),
        { separator: true },
        { label: "Set trim start here", action: () => setDoc({ ...vid, trimStartSecs: Math.min(vid.currentSecs, vid.trimEndSecs) }) },
        { label: "Set trim end here", action: () => setDoc({ ...vid, trimEndSecs: Math.max(vid.currentSecs, vid.trimStartSecs) }) },
        { separator: true },
        isFullscreen
          ? { label: "Exit fullscreen", action: () => void document.exitFullscreen().catch(() => undefined) }
          : { label: "Fullscreen", action: () => void stageRef.current?.requestFullscreen().catch(() => undefined) },
      ]
    : [];

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-(--bg-panel) rounded-2xl">
      {/* Menu bar: VS Code-style dropdowns keep the chrome to one compact row. */}
      <div className="flex shrink-0 flex-wrap items-center gap-0.5 border-b border-(--border) px-2 py-1" role="menubar" aria-label="Editor menu">
        <EditorMenu label="File" open={openMenu === "file"} onToggle={() => setOpenMenu(openMenu === "file" ? null : "file")} onClose={() => setOpenMenu(null)} items={fileMenu} />
        <EditorMenu label="Edit" open={openMenu === "edit"} onToggle={() => setOpenMenu(openMenu === "edit" ? null : "edit")} onClose={() => setOpenMenu(null)} items={editMenu} />
        <EditorMenu label="View" open={openMenu === "view"} onToggle={() => setOpenMenu(openMenu === "view" ? null : "view")} onClose={() => setOpenMenu(null)} items={viewMenu} />
        {doc && <EditorMenu label="Tools" open={openMenu === "tools"} onToggle={() => setOpenMenu(openMenu === "tools" ? null : "tools")} onClose={() => setOpenMenu(null)} items={toolsMenu} />}
        {vid && <EditorMenu label="Video" open={openMenu === "video"} onToggle={() => setOpenMenu(openMenu === "video" ? null : "video")} onClose={() => setOpenMenu(null)} items={videoMenu} />}
        {img && <EditorMenu label="Agent" open={openMenu === "ai"} onToggle={() => setOpenMenu(openMenu === "ai" ? null : "ai")} onClose={() => setOpenMenu(null)} items={aiMenu} />}
        <span className="ml-auto truncate pl-2 text-[11px] text-[var(--text-faint)]" title={doc?.path}>
          {doc ? doc.path : ""}
        </span>
      </div>


      {/* File-path slide-in: stays closed until pulled open via the Path toggle. */}
      <div
        className={`shrink-0 overflow-hidden transition-[max-height,opacity] duration-200 ease-out ${pathOpen ? "max-h-14 opacity-100" : "max-h-0 opacity-0"}`}
        aria-hidden={!pathOpen}
      >
        <div className="flex items-center gap-2 bg-(--bg-panel) px-3 py-2">
          <input
            value={pathDraft}
            onChange={(e) => setPathDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && pathDraft.trim()) void runOpen(pathDraft.trim());
            }}
            placeholder="Paste a media file path and press Enter"
            spellCheck={false}
            aria-label="Media file path"
            tabIndex={pathOpen ? 0 : -1}
            className="min-w-40 flex-1 rounded bg-(--fill-1) px-2 py-1.5 text-[11.5px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-faint)] focus:border-(--border-strong)"
          />
          <button
            type="button"
            disabled={!pathDraft.trim()}
            onClick={() => void runOpen(pathDraft.trim())}
            className="rounded bg-(--fill-2) px-4.5 py-1.5 text-[11.5px] text-[var(--text-primary)] transition hover:bg-(--fill-3) disabled:opacity-50"
          >
            +
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        {/* Stage */}
        <div
          ref={scrollRef}
          style={{
            backgroundImage: "radial-gradient(circle, rgba(255,255,255,0.055) 1px, transparent 1px)",
            backgroundSize: "22px 22px",
          }}
          onPointerDown={(e) => {
            // Dragging the stage background always moves the media itself
            // (canvas tool modes stopPropagation in the Pan tool; content
            // clicks are excluded by the target check).
            if (e.target !== e.currentTarget) return;
            beginPan(e);
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              /* synthetic pointer: bubbling still tracks the drag */
            }
          }}
          onPointerMove={(e) => updatePan(e)}
          onPointerUp={() => endPan()}
          onDoubleClick={(e) => {
            if (e.target === e.currentTarget) resetOffset();
          }}
          className={`flex min-h-0 min-w-0 flex-1 overflow-auto p-4 [overscroll-behavior:contain] ${isPanning ? "cursor-grabbing" : ""}`}
        >
          {!doc && (
            <div className="m-auto flex w-full max-w-md flex-col items-center gap-4 rounded-xl bg-transparent px-6 py-8 text-center shadow-xl">
              <div className="flex items-center gap-2 text-[var(--text-secondary)]">
               
              </div>
              <div>
                <p className="m-0 text-[15px] font-semibold text-[var(--text-primary)]">Media editor  v0.0.1</p>
                <p className="m-0 mt-1 text-[12px] leading-5 text-[var(--text-muted)]">
                  Edit images and videos with the help of an agent 
                  (not perfected yet and still in the works)
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => void openKind("image")}
                  className="rounded-md bg-(--fill-2) px-3 py-1.5 text-[12px] text-[var(--text-primary)] transition hover:bg-(--fill-3)"
                >
                  Open image…
                </button>
                <button
                  type="button"
                  onClick={() => void openKind("video")}
                  className="rounded-md bg-(--fill-2) px-3 py-1.5 text-[12px] text-[var(--text-primary)] transition hover:bg-(--fill-3)"
                >
                  Open video…
                </button>
              </div>
            </div>
          )}
          {img && (
            <canvas
              ref={canvasRef}
              onPointerDown={onCanvasPointerDown}
              onPointerMove={onCanvasPointerMove}
              onPointerUp={onCanvasPointerUp}
              style={{
                transform: `translate(${img.offset.x}px, ${img.offset.y}px)`,
                ...(zoomPct
                  ? { width: `${zoomPct}%`, height: "auto" as const, maxWidth: "none", maxHeight: "none" }
                  : {}),
              }}
              onDoubleClick={resetOffset}
              className={`m-auto max-h-full max-w-full touch-none rounded-[4px] shadow-lg ring-1 ring-white/10 ${isPanning ? "cursor-grabbing" : mode === "pan" ? "cursor-grab" : mode === "brush" || mode === "crop" || mode === "pick" ? "cursor-crosshair" : "cursor-move"}`}
              aria-label="Image canvas"
            />
          )}
          {vid && (
            <div
              ref={stageRef}
              style={{ transform: `translate(${vid.offset.x}px, ${vid.offset.y}px)` }}
              className="media-stage-fullscreen m-auto flex h-full max-h-full w-full max-w-5xl flex-col gap-3"
            >
              <div
                className={`flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded bg-black/50 ${isPanning ? "cursor-grabbing" : "cursor-grab"}`}
                onPointerDown={(e) => beginPan(e)}
                onDoubleClick={resetOffset}
                title="Drag to move the video in the stage (double-click re-centers)"
              >
              {videoSrc ? (
                <video
                  ref={videoRef}
                  src={videoSrc}
                  poster={frameUrl ?? undefined}
                  muted={muted}
                  playsInline
                  preload="metadata"
                  onPlay={() => setPlaying(true)}
                  onPause={() => setPlaying(false)}
                  onLoadedMetadata={(e) => {
                    e.currentTarget.playbackRate = rate;
                  }}
                  onTimeUpdate={(e) => {
                    const t = e.currentTarget.currentTime;
                    const cur = docRef.current;
                    if (cur?.kind === "video" && Math.abs(t - cur.currentSecs) > 0.08) {
                      setDoc({ ...cur, currentSecs: t });
                    }
                  }}
                  style={{ filter: videoCssFilter }}
                  className="h-full w-auto max-w-full object-contain"
                  aria-label="Video preview"
                />
              ) : frameUrl ? (
                <img src={frameUrl} alt="Current video frame" style={{ filter: videoCssFilter }} className="h-full w-auto max-w-full object-contain" />
              ) : (
                <div className="flex h-40 items-center justify-center rounded bg-(--fill-1) text-[11.5px] text-[var(--text-faint)]">
                  {busy ? "Extracting frame…" : "No frame yet"}
                </div>
              )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  aria-label={playing ? "Pause video" : "Play video"}
                  onClick={() => {
                    const el = videoRef.current;
                    if (!el) return;
                    if (el.paused) void el.play().catch(() => undefined);
                    else el.pause();
                  }}
                  className="h-6 rounded-md bg-(--fill-1) px-2 text-[11.5px] text-[var(--text-primary)] transition-colors hover:bg-(--fill-2)"
                >
                  {playing ? <IoPauseOutline/> : <IoPlay/>}
                </button>
                <button type="button" aria-label="Step back 1 second" onClick={() => void seekVideo(vid.currentSecs - 1)} className="rounded bg-(--fill-1) px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:bg-(--fill-2)">-1s</button>
                <button type="button" aria-label="Step forward 1 second" onClick={() => void seekVideo(vid.currentSecs + 1)} className="rounded bg-(--fill-1) px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:bg-(--fill-2)">+1s</button>
                <button type="button" aria-label="Step back one frame" onClick={() => void seekVideo(vid.currentSecs - 1 / 30)} className="rounded bg-(--fill-1) px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:bg-(--fill-2)">−1f</button>
                <button type="button" aria-label="Step forward one frame" onClick={() => void seekVideo(vid.currentSecs + 1 / 30)} className="rounded bg-(--fill-1) px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:bg-(--fill-2)">+1f</button>
                <button type="button" aria-label="Go to start" onClick={() => void seekVideo(0)} className="rounded bg-(--fill-1) px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:bg-(--fill-2)">|◀</button>
                <input
                  type="range"
                  min={0}
                  max={vid.durationSecs || 0}
                  step={0.05}
                  value={vid.currentSecs}
                  aria-label="Seek"
                  className="min-w-24 flex-1"
                  onChange={(e) => void seekVideo(Number(e.target.value))}
                />
                <select
                  value={rate}
                  aria-label="Playback speed"
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setRate(v);
                    if (videoRef.current) videoRef.current.playbackRate = v;
                  }}
                  className="ui-select-ghost text-[11px]"
                >
                  {[0.5, 1, 1.5, 2].map((r) => (
                    <option key={r} value={r}>{r}×</option>
                  ))}
                </select>
                <button
                  type="button"
                  aria-pressed={muted}
                  onClick={() => setMuted((v) => !v)}
                  className={`rounded px-2 py-1 text-[11px] transition ${muted ? "bg-(--fill-2) text-[var(--text-primary)]" : "text-[var(--text-muted)] hover:bg-(--fill-1)"}`}
                >
                  {muted ? "Muted" : "Sound"}
                </button>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={Math.round((vid.volume ?? 1) * 100)}
                  aria-label="Volume"
                  className="w-20"
                  onChange={(e) => setDoc({ ...vid, volume: Number(e.target.value) / 100 })}
                />
                <button
                  type="button"
                  aria-pressed={vid.loop}
                  aria-label="Toggle loop playback"
                  onClick={() => setDoc({ ...vid, loop: !vid.loop })}
                  className={`rounded px-2 py-1 text-[11px] transition ${vid.loop ? "bg-(--fill-2) text-[var(--text-primary)]" : "text-[var(--text-muted)] hover:bg-(--fill-1)"}`}
                >
                  Loop
                </button>
                {isFullscreen ? (
                  <button
                    type="button"
                    aria-label="Exit fullscreen"
                    onClick={() => void document.exitFullscreen().catch(() => undefined)}
                    className="rounded bg-(--fill-2) px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] transition hover:bg-(--fill-3)"
                  >
                    Exit fullscreen
                  </button>
                ) : (
                  <button
                    type="button"
                    aria-label="Fullscreen video"
                    onClick={() => void stageRef.current?.requestFullscreen().catch(() => undefined)}
                    className="rounded bg-(--fill-1) px-2 py-1 text-[11px] text-[var(--text-secondary)] transition hover:bg-(--fill-2)"
                  >
                    Fullscreen
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Set trim start at playhead"
                  onClick={() => setDoc({ ...vid, trimStartSecs: Math.min(vid.currentSecs, vid.trimEndSecs) })}
                  className="rounded bg-(--fill-1) px-2 py-1 text-[11px] text-[var(--text-secondary)] transition hover:bg-(--fill-2)"
                >
                  Set start here
                </button>
                <button
                  type="button"
                  aria-label="Set trim end at playhead"
                  onClick={() => setDoc({ ...vid, trimEndSecs: Math.max(vid.currentSecs, vid.trimStartSecs) })}
                  className="rounded bg-(--fill-1) px-2 py-1 text-[11px] text-[var(--text-secondary)] transition hover:bg-(--fill-2)"
                >
                  Set end here
                </button>
                <button
                  type="button"
                  aria-label="Extract frame at playhead"
                  onClick={() =>
                    void (async () => {
                      try {
                        const out = await extractFrameToFile(vid);
                        setMsg(`Frame saved to ${out}`);
                      } catch (e) {
                        setMsg(e instanceof Error ? e.message : String(e));
                      }
                    })()
                  }
                  className="rounded bg-(--fill-1) px-2 py-1 text-[11px] text-[var(--text-secondary)] transition hover:bg-(--fill-2)"
                >
                  Save frame
                </button>
                <button
                  type="button"
                  aria-label="Reset trim to full video"
                  onClick={() => setDoc({ ...vid, trimStartSecs: 0, trimEndSecs: vid.durationSecs })}
                  className="rounded bg-(--fill-1) px-2 py-1 text-[11px] text-[var(--text-secondary)] transition hover:bg-(--fill-2)"
                >
                  Full range
                </button>
              </div>
              {stripUrl ? (
                <div className="relative h-14 shrink-0 overflow-hidden rounded-lg bg-black/40">
                  <img
                    src={stripUrl}
                    alt="Video filmstrip — click to seek"
                    className="h-full w-full cursor-pointer object-cover"
                    onClick={(e) => {
                      const rect = (e.target as HTMLImageElement).getBoundingClientRect();
                      const frac = clamp01((e.clientX - rect.left) / rect.width);
                      void seekVideo(frac * vid.durationSecs);
                    }}
                  />
                  <div
                    className="pointer-events-none absolute inset-y-0 bg-white/15"
                    style={{
                      left: `${(vid.trimStartSecs / Math.max(0.001, vid.durationSecs)) * 100}%`,
                      width: `${((vid.trimEndSecs - vid.trimStartSecs) / Math.max(0.001, vid.durationSecs)) * 100}%`,
                    }}
                  />
                  <div
                    className="pointer-events-none absolute inset-y-0 w-0.5 bg-white/80"
                    style={{ left: `${(vid.trimStartSecs / Math.max(0.001, vid.durationSecs)) * 100}%` }}
                  />
                  <div
                    className="pointer-events-none absolute inset-y-0 w-0.5 bg-white/80"
                    style={{ left: `${(vid.trimEndSecs / Math.max(0.001, vid.durationSecs)) * 100}%` }}
                  />
                  <div
                    className="pointer-events-none absolute inset-y-0 w-0.5 bg-red-500 shadow-[0_0_6px_rgba(239,68,68,0.9)]"
                    style={{ left: `${(vid.currentSecs / Math.max(0.001, vid.durationSecs)) * 100}%` }}
                  />
                </div>
              ) : (
                <div className="text-[11px] text-[var(--text-faint)]">Filmstrip unavailable (ffmpeg needed).</div>
              )}
              <div className="text-[11px] text-[var(--text-muted)]">
                Playhead {vid.currentSecs.toFixed(2)}s of {vid.durationSecs.toFixed(2)}s
                {vid.width && vid.height ? ` · ${vid.width}x${vid.height}` : ""}
              </div>
            </div>
          )}
        </div>

        {/* Sidebar resize divider: drag to resize, double-click resets,
            arrow keys when focused. Width persists across sessions. */}
        {doc && !sidebarHidden && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize sidebar"
            tabIndex={0}
            title="Drag to resize sidebar (double-click resets)"
            className="group relative z-10 w-1.5 shrink-0 cursor-col-resize touch-none hover:bg-white/5 focus-visible:bg-white/10 focus-visible:outline-none"
            onPointerDown={(e) => {
              sidebarDragRef.current = { startX: e.clientX, startW: sidebarW };
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                /* synthetic pointer */
              }
            }}
            onPointerMove={(e) => {
              const d = sidebarDragRef.current;
              if (!d) return;
              setSidebarW(clamp(d.startW + (d.startX - e.clientX), 180, 420));
            }}
            onPointerUp={() => {
              sidebarDragRef.current = null;
            }}
            onDoubleClick={() => setSidebarW(240)}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft") setSidebarW((w) => clamp(w + 16, 180, 420));
              if (e.key === "ArrowRight") setSidebarW((w) => clamp(w - 16, 180, 420));
            }}
          >
            <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-white/0 transition-colors group-hover:bg-white/25" />
          </div>
        )}

        {/* Sidebar */}
        {img && !sidebarHidden && (
          <div
            style={{ width: sidebarW }}
            className="flex min-h-0 shrink-0 flex-col gap-4 overflow-y-auto [overscroll-behavior:contain] border-l border-(--border) p-3"
          >
            <div className={groupClass("crop")}>
            <div id="ed-tool">
              <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">Tool</div>
              <div className="flex gap-1">
                {(
                  [
                    ["move", "Move text"],
                    ["pan", "Pan"],
                    ["crop", "Crop drag"],
                    ["brush", "Brush"],
                    ["pick", "Pick color"],
                  ] as Array<[ToolMode, string]>
                ).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={mode === m}
                    onClick={() => setMode(m)}
                    className={`rounded px-2 py-1 text-[11px] transition ${mode === m ? "bg-(--fill-2) text-[var(--text-primary)]" : "text-[var(--text-muted)] hover:bg-(--fill-1)"}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {img.crop && (
                <button
                  type="button"
                  onClick={() => act((c) => ({ ...(c as MediaEditorImageState), crop: null }))}
                  className="mt-1.5 rounded px-2 py-1 text-[11px] text-[var(--text-secondary)] transition hover:bg-(--fill-1)"
                >
                  Clear crop ({Math.round(img.crop.width * 100)}% × {Math.round(img.crop.height * 100)}%)
                </button>
              )}
              <div className="mt-2 flex items-center gap-1">
                <span className="text-[10px] text-[var(--text-muted)]">Crop</span>
                {(
                  [
                    ["Free", null],
                    ["1:1", 1],
                    ["16:9", 16 / 9],
                    ["4:3", 4 / 3],
                    ["3:2", 3 / 2],
                  ] as Array<[string, number | null]>
                ).map(([label, aspect]) => (
                  <button
                    key={label}
                    type="button"
                    aria-label={`Crop aspect ${label}`}
                    onClick={() => {
                      if (!aspect) {
                        act((c) => ({ ...c, crop: null }));
                        return;
                      }
                      act((c) => {
                        const curA = c.width / Math.max(1, c.height);
                        let w = 1;
                        let h = 1;
                        if (curA > aspect) w = clamp01((c.height * aspect) / c.width);
                        else h = clamp01((c.width / aspect) / c.height);
                        return { ...c, crop: { x: (1 - w) / 2, y: (1 - h) / 2, width: w, height: h } };
                      });
                    }}
                    className="rounded px-2 py-0.5 text-[10.5px] text-[var(--text-muted)] transition hover:bg-(--fill-1) hover:text-[var(--text-primary)]"
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            </div>

            <div className={groupClass("adjust")}>
            <div id="ed-adjust" className="flex flex-col gap-2">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">Adjust</div>
              {(
                [
                  ["brightness", "Brightness", 0, 300, "%"],
                  ["contrast", "Contrast", 0, 300, "%"],
                  ["saturation", "Saturation", 0, 300, "%"],
                  ["grayscale", "Grayscale", 0, 100, "%"],
                  ["hue", "Hue", -180, 180, "°"],
                  ["sepia", "Sepia", 0, 100, "%"],
                  ["invert", "Invert", 0, 100, "%"],
                  ["blur", "Blur", 0, 50, "px"],
                ] as Array<[keyof ImageAdjustments, string, number, number, string]>
              ).map(([key, label, min, max, unit]) => (
                <label key={key} className="block">
                  <span className="flex justify-between text-[11px] text-[var(--text-secondary)]">
                    <span>{label}</span>
                    <span className="tabular-nums">{img.adjustments[key]}{unit}</span>
                  </span>
                  <input
                    type="range"
                    min={min}
                    max={max}
                    step={key === "blur" ? 0.5 : 1}
                    value={img.adjustments[key]}
                    aria-label={label}
                    className="w-full"
                    onPointerDown={commitStart}
                    onPointerUp={commitEnd}
                    onChange={(e) => adjust({ [key]: Number(e.target.value) } as Partial<ImageAdjustments>, false)}
                  />
                </label>
              ))}
            </div>
            </div>

            <div className={groupClass("adjust")}>
            <div className="flex flex-col gap-2">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">Light &amp; white balance</div>
              {<DocSlider label="Exposure" value={img.exposure} min={-3} max={3} step={0.1} onChange={(v) => patchImage({ exposure: v })} unit=" EV" onCommitStart={commitStart} onCommitEnd={commitEnd} />}
              {<DocSlider label="Temperature" value={img.temperature} min={-100} max={100} step={1} onChange={(v) => patchImage({ temperature: v })} onCommitStart={commitStart} onCommitEnd={commitEnd} />}
              {<DocSlider label="Tint" value={img.tint} min={-100} max={100} step={1} onChange={(v) => patchImage({ tint: v })} onCommitStart={commitStart} onCommitEnd={commitEnd} />}
              {<DocSlider label="Sharpen" value={img.sharpen} min={0} max={5} step={0.1} onChange={(v) => patchImage({ sharpen: v })} onCommitStart={commitStart} onCommitEnd={commitEnd} />}
            </div>
            </div>

            <div className={groupClass("adjust")}>
            <div className="flex flex-col gap-1">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">Vignette</div>
              <label className="block">
                <span className="flex justify-between text-[11px] text-[var(--text-secondary)]">
                  <span>Darken edges</span>
                  <span className="tabular-nums">{img.vignette}%</span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={img.vignette}
                  aria-label="Vignette"
                  className="w-full"
                  onPointerDown={commitStart}
                    onPointerUp={commitEnd}
                  onChange={(e) => {
                    const cur = docRef.current;
                    if (cur?.kind === "image") setDoc({ ...cur, vignette: Number(e.target.value) });
                  }}
                />
              </label>
            </div>
            </div>

            <div className={groupClass("adjust")}>
            <div className="flex flex-col gap-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">Presets</div>
              <div className="flex flex-wrap gap-1">
                {FILTER_PRESETS.map((p) => (
                  <button
                    key={p.name}
                    type="button"
                    onClick={() => {
                      pushHistory();
                      const cur = docRef.current;
                      if (cur?.kind === "image") {
                        setDoc({ ...cur, adjustments: { ...DEFAULT_ADJUSTMENTS, ...p.adj } });
                      }
                    }}
                    className="rounded bg-(--fill-1) px-2 py-1 text-[11px] text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
                  >
                    {p.name}
                  </button>
                ))}
              </div>
            </div>
            </div>

            <div className={groupClass("crop")}>
            <div id="ed-transform" className="flex flex-col gap-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">Transform</div>
              <div className="flex gap-1">
                <button type="button" onClick={() => act((c) => ({ ...(c as MediaEditorImageState), rotation: (((c as MediaEditorImageState).rotation - 90) % 360 + 360) % 360 }))} className="rounded bg-(--fill-1) px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:bg-(--fill-2)">⟲ 90°</button>
                <button type="button" onClick={() => act((c) => ({ ...(c as MediaEditorImageState), rotation: ((c as MediaEditorImageState).rotation + 90) % 360 }))} className="rounded bg-(--fill-1) px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:bg-(--fill-2)">⟳ 90°</button>
                <button type="button" onClick={() => act((c) => ({ ...(c as MediaEditorImageState), flipH: !(c as MediaEditorImageState).flipH }))} className="rounded bg-(--fill-1) px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:bg-(--fill-2)">Flip H</button>
                <button type="button" onClick={() => act((c) => ({ ...(c as MediaEditorImageState), flipV: !(c as MediaEditorImageState).flipV }))} className="rounded bg-(--fill-1) px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:bg-(--fill-2)">Flip V</button>
              </div>
              <label className="mt-1 block">
                <span className="flex justify-between text-[11px] text-[var(--text-secondary)]"><span>Export width (px)</span><span className="tabular-nums">{img.resizeWidth ?? "source"}</span></span>
                <input
                  type="number"
                  min={16}
                  placeholder={String(img.width)}
                  aria-label="Export width"
                  className="w-full rounded border border-(--border) bg-(--fill-1) px-2 py-1 text-[11.5px] text-[var(--text-primary)] outline-none"
                  onChange={(e) => {
                    const v = Math.round(Number(e.target.value) || 0);
                    act((c) => ({ ...(c as MediaEditorImageState), resizeWidth: v >= 16 ? v : null }));
                  }}
                />
              </label>
              <div className="flex items-center gap-1">
                <span className="text-[10px] text-[var(--text-muted)]">Resize</span>
                {(
                  [
                    ["Source", null],
                    ["50%", 0.5],
                    ["25%", 0.25],
                  ] as Array<[string, number | null]>
                ).map(([label, pct]) => (
                  <button
                    key={label}
                    type="button"
                    aria-label={`Resize to ${label}`}
                    onClick={() =>
                      act((c) => ({
                        ...(c as MediaEditorImageState),
                        resizeWidth: pct ? Math.max(16, Math.round((c as MediaEditorImageState).width * pct)) : null,
                      }))
                    }
                    className="rounded px-2 py-0.5 text-[10.5px] text-[var(--text-muted)] transition hover:bg-(--fill-1) hover:text-[var(--text-primary)]"
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            </div>

            <div className={groupClass("frame")}>
            <div id="ed-frame" className="flex flex-col gap-2">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">Frame</div>
              {<DocSlider label="Border" value={img.borderWidth * 100} min={0} max={25} step={0.5} onChange={(v) => patchImage({ borderWidth: v / 100 })} unit="%" onCommitStart={commitStart} onCommitEnd={commitEnd} />}
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-[var(--text-secondary)]">Border color</span>
                <input type="color" value={img.borderColor} onChange={(e) => patchImage({ borderColor: e.target.value })} aria-label="Border color" className="h-6 w-9 cursor-pointer rounded border border-(--border) bg-transparent" />
              </div>
              {<DocSlider label="Corner radius" value={img.cornerRadius * 100} min={0} max={50} step={0.5} onChange={(v) => patchImage({ cornerRadius: v / 100 })} unit="%" onCommitStart={commitStart} onCommitEnd={commitEnd} />}
            </div>
            </div>

            <div className={groupClass("shape")}>
            <div id="ed-shapes" className="flex flex-col gap-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">Shapes</div>
              <div className="flex flex-wrap gap-1">
                {(["rect", "ellipse", "line", "arrow"] as const).map((type) => (
                  <button
                    key={type}
                    type="button"
                    aria-label={`Add ${type}`}
                    onClick={() =>
                      act((c) => ({
                        ...c,
                        shapes: [
                          ...c.shapes,
                          { type, color: brushColor, size: 0.006, x1: 0.3, y1: 0.3, x2: 0.7, y2: 0.7 },
                        ],
                      }))
                    }
                    className="rounded bg-(--fill-1) px-2 py-0.5 text-[10.5px] capitalize text-[var(--text-muted)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
                  >
                    + {type}
                  </button>
                ))}
              </div>
              {img.shapes.length > 0 && (
                <div className="flex flex-col gap-0.5">
                  {img.shapes.map((s, i) => (
                    <div key={i} className="flex items-center gap-1.5 text-[10.5px] text-[var(--text-muted)]">
                      <span className="h-2 w-2 rounded-sm" style={{ background: s.color }} />
                      <span className="flex-1 capitalize">{s.type}</span>
                      <button type="button" aria-label={`Delete ${s.type}`} onClick={() => act((c) => ({ ...c, shapes: c.shapes.filter((_, j) => j !== i) }))} className="rounded px-1 transition hover:bg-red-500/10 hover:text-[var(--danger)]">✕</button>
                    </div>
                  ))}
                </div>
              )}
            </div>
            </div>

            <div className={groupClass("redact")}>
            <div id="ed-redact" className="flex flex-col gap-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">Redaction</div>
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => act((c) => ({ ...c, redactions: [...c.redactions, { x: 0.35, y: 0.35, width: 0.3, height: 0.3, block: 14 }] }))}
                  className="rounded bg-(--fill-1) px-2 py-0.5 text-[10.5px] text-[var(--text-muted)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
                >
                  + Mosaic at center
                </button>
                {img.crop && (
                  <button
                    type="button"
                    onClick={() => act((c) => ({ ...c, redactions: [...c.redactions, { ...(c.crop as CropRect), block: 18 }] }))}
                    className="rounded bg-(--fill-1) px-2 py-0.5 text-[10.5px] text-[var(--text-muted)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
                  >
                    + Mosaic over crop
                  </button>
                )}
              </div>
              {img.redactions.length > 0 && (
                <div className="flex flex-col gap-0.5">
                  {img.redactions.map((r, i) => (
                    <div key={i} className="flex items-center gap-1.5 text-[10.5px] text-[var(--text-muted)]">
                      <span className="flex-1 tabular-nums">{Math.round(r.width * 100)}% × {Math.round(r.height * 100)}% @ {Math.round(r.x * 100)},{Math.round(r.y * 100)}</span>
                      <button type="button" aria-label="Delete redaction" onClick={() => act((c) => ({ ...c, redactions: c.redactions.filter((_, j) => j !== i) }))} className="rounded px-1 transition hover:bg-red-500/10 hover:text-[var(--danger)]">✕</button>
                    </div>
                  ))}
                </div>
              )}
            </div>
            </div>

            <div className={groupClass("ai")}>
            <div id="ed-ai" className="flex flex-col gap-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">AI edit</div>
              <div className="text-[10px] leading-4 text-[var(--text-faint)]">
                Background removal, object erase, upscale, restyle… runs on your cloud image model and saves a new file.
              </div>
              <input
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && onAiEdit && aiPrompt.trim() && !aiBusy) {
                    void (async () => {
                      setAiBusy(true);
                      setAiStatus("");
                      try {
                        setAiStatus(`Saved to ${await onAiEdit(aiPrompt.trim())}`);
                      } catch (err) {
                        setAiStatus(err instanceof Error ? err.message : String(err));
                      } finally {
                        setAiBusy(false);
                      }
                    })();
                  }
                }}
                placeholder={
                  onAiEdit || onAiGenerate ? "e.g. remove the background, or describe media to generate" : "Needs a cloud model"
                }
                aria-label="AI edit prompt"
                disabled={(!onAiEdit && !onAiGenerate) || aiBusy}
                className="w-full rounded bg-(--fill-1) px-2 py-1.5 text-[11.5px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-faint)] disabled:opacity-50"
              />
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  disabled={!onAiEdit || aiBusy || !aiPrompt.trim()}
                  onClick={() =>
                    void (async () => {
                      if (!onAiEdit) return;
                      setAiBusy(true);
                      setAiStatus("");
                      try {
                        setAiStatus(`Saved to ${await onAiEdit(aiPrompt.trim())}`);
                      } catch (err) {
                        setAiStatus(err instanceof Error ? err.message : String(err));
                      } finally {
                        setAiBusy(false);
                      }
                    })()
                  }
                  className="rounded bg-(--fill-2) px-2.5 py-1.5 text-[11.5px] text-[var(--text-primary)] transition hover:bg-(--fill-3) disabled:opacity-50"
                >
                  {aiBusy ? "Working…" : "Apply AI edit"}
                </button>
                {(
                  [
                    ["image", "Generate image"],
                    ["video", "Generate video"],
                  ] as Array<["image" | "video", string]>
                ).map(([kind, label]) => (
                  <button
                    key={kind}
                    type="button"
                    disabled={!onAiGenerate || aiBusy || !aiPrompt.trim()}
                    onClick={() =>
                      void (async () => {
                        if (!onAiGenerate) return;
                        setAiBusy(true);
                        setAiStatus("");
                        try {
                          setAiStatus(`Saved to ${await onAiGenerate(kind, aiPrompt.trim())}`);
                        } catch (err) {
                          setAiStatus(err instanceof Error ? err.message : String(err));
                        } finally {
                          setAiBusy(false);
                        }
                      })()
                    }
                    className="rounded bg-(--fill-1) px-2.5 py-1.5 text-[11.5px] text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)] disabled:opacity-50"
                  >
                    {label}
                  </button>
                ))}
              </div>
              {aiStatus && (
                <div className="break-words text-[10px] leading-4 text-[var(--text-muted)]" role="status">
                  {aiStatus}
                </div>
              )}
            </div>
            </div>

            <div className={groupClass("draw")}>
            <div id="ed-brush" className="flex flex-col gap-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">Brush &amp; text</div>
              <div className="flex items-center gap-2">
                <input type="color" value={brushColor} onChange={(e) => setBrushColor(e.target.value)} aria-label="Brush color" className="h-7 w-10 cursor-pointer rounded border border-(--border) bg-transparent" />
                <input type="range" min={0.002} max={0.08} step={0.002} value={brushSize} onChange={(e) => setBrushSize(Number(e.target.value))} aria-label="Brush size" className="flex-1" />
                <button
                  type="button"
                  aria-pressed={eraseMode}
                  aria-label="Eraser (removes brush paint only)"
                  onClick={() => setEraseMode((v) => !v)}
                  className={`rounded px-2 py-1 text-[11px] transition ${eraseMode ? "bg-(--fill-2) text-[var(--text-primary)]" : "text-[var(--text-muted)] hover:bg-(--fill-1)"}`}
                >
                  Eraser
                </button>
              </div>
              <label className="block">
                <span className="flex justify-between text-[11px] text-[var(--text-secondary)]">
                  <span>Brush opacity</span>
                  <span className="tabular-nums">{Math.round(brushOpacity * 100)}%</span>
                </span>
                <input
                  type="range"
                  min={0.05}
                  max={1}
                  step={0.05}
                  value={brushOpacity}
                  onChange={(e) => setBrushOpacity(Number(e.target.value))}
                  aria-label="Brush opacity"
                  className="w-full"
                />
              </label>
              <div className="flex gap-1">
                <input
                  value={textDraft}
                  onChange={(e) => setTextDraft(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") addTextManual(); }}
                  placeholder="Text to add…"
                  aria-label="Text to add"
                  className="min-w-0 flex-1 rounded border border-(--border) bg-(--fill-1) px-2 py-1 text-[11.5px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-faint)]"
                />
                <button type="button" onClick={addTextManual} className="rounded bg-(--fill-2) px-2 py-1 text-[11px] text-[var(--text-primary)] hover:bg-(--fill-3)">Add</button>
              </div>
              {img.texts.length > 0 && (
                <div className="flex flex-col gap-0.5">
                  {img.texts.map((t, i) => (
                    <div key={i} className="flex items-center gap-1.5 text-[10.5px] text-[var(--text-muted)]">
                      <span className="h-2 w-2 rounded-full" style={{ background: t.color }} />
                      <span className="min-w-0 flex-1 truncate">{t.text}</span>
                      <button type="button" aria-label={`Delete text ${t.text}`} onClick={() => act((c) => ({ ...c, texts: c.texts.filter((_, j) => j !== i) }))} className="rounded px-1 transition hover:bg-red-500/10 hover:text-[var(--danger)]">✕</button>
                    </div>
                  ))}
                </div>
              )}
              <button
                type="button"
                onClick={() => act((c) => ({ ...(c as MediaEditorImageState), strokes: [], texts: [] }))}
                className="w-fit rounded px-2 py-1 text-[11px] text-[var(--text-secondary)] transition hover:bg-(--fill-1)"
              >
                Clear brush &amp; text ({img.strokes.length + img.texts.length})
              </button>
              <button
                type="button"
                onClick={() => act((c) => ({ ...(c as MediaEditorImageState), adjustments: { ...DEFAULT_ADJUSTMENTS }, rotation: 0, flipH: false, flipV: false, crop: null, resizeWidth: null, strokes: [], texts: [] }))}
                className="w-fit rounded px-2 py-1 text-[11px] text-[var(--text-secondary)] transition hover:bg-red-500/10 hover:text-[var(--danger)]"
              >
                Reset all
              </button>
            </div>
            </div>
            <div className="text-[10px] leading-4 text-[var(--text-faint)]">
              {img.path} · {img.width}×{img.height}
            </div>
          </div>
        )}

        {vid && !sidebarHidden && (
          <div
            style={{ width: sidebarW }}
            className="flex min-h-0 shrink-0 flex-col gap-3 overflow-y-auto [overscroll-behavior:contain] border-l border-(--border) p-3"
          >
            <div className={groupClass("trim")}>
            <div id="ed-vtrim" className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">Trim</div>
            <TrimRange
              duration={vid.durationSecs}
              minLength={0.1}
              step={0.05}
              value={trimDraft ?? [vid.trimStartSecs, vid.trimEndSecs]}
              onChange={(points) => setTrimDraft(points)}
              onCommit={(points) => {
                setTrimDraft(null);
                setDoc({
                  ...vid,
                  trimStartSecs: clamp(points[0], 0, vid.trimEndSecs),
                  trimEndSecs: clamp(points[1], vid.trimStartSecs, vid.durationSecs),
                });
              }}
              height={62}
              bars={96}
              showPreview={false}
              showTimes
              showRuler={false}
              accentColor="var(--accent)"
              inkColor="var(--text-primary)"
              mutedColor="var(--text-faint)"
              surfaceColor="var(--bg-panel)"
              trackColor="var(--bg-base)"
              ariaLabel="Trim clip range"
            />
            <label className="block">
              <span className="flex justify-between text-[11px] text-[var(--text-secondary)]"><span>Scrub (s)</span><span className="tabular-nums">{vid.currentSecs.toFixed(2)}</span></span>
              <input type="range" min={0} max={vid.durationSecs} step={0.1} value={vid.currentSecs} aria-label="Scrub seconds" className="w-full"
                onChange={(e) => void seekVideo(Number(e.target.value))} />
            </label>
            <div className="text-[11px] text-[var(--text-muted)]">
              Clip: {vid.trimStartSecs.toFixed(2)}s → {vid.trimEndSecs.toFixed(2)}s ({(vid.trimEndSecs - vid.trimStartSecs).toFixed(2)}s)
            </div>
            <div className="flex items-center gap-2">
              <label className="flex-1">
                <span className="text-[10px] text-[var(--text-muted)]">Start (s)</span>
                <input
                  type="number"
                  min={0}
                  max={vid.durationSecs}
                  step={0.05}
                  value={vid.trimStartSecs}
                  aria-label="Trim start numeric"
                  className="w-full rounded bg-(--fill-1) px-2 py-1 text-[11.5px] text-[var(--text-primary)] outline-none"
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v)) setDoc({ ...vid, trimStartSecs: clamp(v, 0, vid.trimEndSecs) });
                  }}
                />
              </label>
              <label className="flex-1">
                <span className="text-[10px] text-[var(--text-muted)]">End (s)</span>
                <input
                  type="number"
                  min={0}
                  max={vid.durationSecs}
                  step={0.05}
                  value={vid.trimEndSecs}
                  aria-label="Trim end numeric"
                  className="w-full rounded bg-(--fill-1) px-2 py-1 text-[11.5px] text-[var(--text-primary)] outline-none"
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v)) setDoc({ ...vid, trimEndSecs: clamp(v, vid.trimStartSecs, vid.durationSecs) });
                  }}
                />
              </label>
            </div>
            </div>
            <div className={groupClass("color")}>
            <div id="ed-vcolor" className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">Export color</div>
            <div className="text-[10px] leading-4 text-[var(--text-faint)]">Live preview, and baked into the exported trim.</div>
            {(
              [
                ["brightness", "Brightness", 0, 300, "%"],
                ["contrast", "Contrast", 0, 300, "%"],
                ["saturation", "Saturation", 0, 300, "%"],
                ["hue", "Hue", -180, 180, "°"],
              ] as Array<[keyof ImageAdjustments, string, number, number, string]>
            ).map(([key, label, min, max, unit]) => {
              const adj = vid.adjustments ?? DEFAULT_ADJUSTMENTS;
              return (
                <label key={key} className="block">
                  <span className="flex justify-between text-[11px] text-[var(--text-secondary)]">
                    <span>{label}</span>
                    <span className="tabular-nums">{adj[key]}{unit}</span>
                  </span>
                  <input
                    type="range"
                    min={min}
                    max={max}
                    step={1}
                    value={adj[key]}
                    aria-label={`Video ${label}`}
                    className="w-full"
                    onChange={(e) =>
                      setDoc({ ...vid, adjustments: { ...adj, [key]: Number(e.target.value) } })
                    }
                  />
                </label>
              );
            })}
            </div>
            <div className={groupClass("effects")}>
            <div id="ed-veffects" className="flex flex-col gap-2">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">Effects &amp; audio</div>
              <div className="flex flex-wrap gap-1">
                {(
                  [
                    ["denoise", "Denoise"],
                    ["deinterlace", "Deinterlace"],
                    ["stabilize", "Stabilize"],
                    ["normalizeAudio", "Normalize audio"],
                    ["boomerang", "Boomerang"],
                  ] as Array<[keyof MediaEditorVideoState, string]>
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={Boolean(vid[key])}
                    aria-label={label}
                    onClick={() => setDoc({ ...vid, [key]: !vid[key] })}
                    className={`rounded px-2 py-1 text-[11px] transition ${vid[key] ? "bg-(--fill-2) text-[var(--text-primary)]" : "text-[var(--text-muted)] hover:bg-(--fill-1)"}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <label className="block">
                <span className="flex justify-between text-[11px] text-[var(--text-secondary)]"><span>Loop count</span><span className="tabular-nums">×{vid.loopCount}</span></span>
                <input type="range" min={1} max={5} step={1} value={vid.loopCount} aria-label="Loop count" className="w-full"
                  onChange={(e) => setDoc({ ...vid, loopCount: Number(e.target.value) })} />
              </label>
              <label className="block">
                <span className="flex justify-between text-[11px] text-[var(--text-secondary)]"><span>Audio gain</span><span className="tabular-nums">{vid.audioVolumeDb > 0 ? "+" : ""}{vid.audioVolumeDb} dB</span></span>
                <input type="range" min={-20} max={20} step={1} value={vid.audioVolumeDb} aria-label="Audio gain dB" className="w-full"
                  onChange={(e) => setDoc({ ...vid, audioVolumeDb: Number(e.target.value) })} />
              </label>
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">Crop</div>
              {(
                [
                  ["9:16", 9 / 16],
                  ["1:1", 1],
                  ["16:9", 16 / 9],
                ] as Array<[string, number]>
              ).map(([label, ratio]) => (
                <button
                  key={label}
                  type="button"
                  aria-label={`Center crop ${label}`}
                  onClick={() => {
                    const w = vid.width ?? 1280;
                    const h = vid.height ?? 720;
                    const srcRatio = w / h;
                    const cw = srcRatio > ratio ? ratio / srcRatio : 1;
                    const ch = srcRatio > ratio ? 1 : srcRatio / ratio;
                    setDoc({ ...vid, crop: { x: (1 - cw) / 2, y: (1 - ch) / 2, width: cw, height: ch } });
                  }}
                  className="w-fit rounded px-2 py-0.5 text-[10.5px] text-[var(--text-muted)] transition hover:bg-(--fill-1) hover:text-[var(--text-primary)]"
                >
                  Center crop {label}
                </button>
              ))}
              {vid.crop ? (
                <div className="flex items-center gap-1.5 text-[10.5px] text-[var(--text-muted)]">
                  <span className="flex-1 tabular-nums">{Math.round(vid.crop.width * 100)}% × {Math.round(vid.crop.height * 100)}% @ {Math.round(vid.crop.x * 100)},{Math.round(vid.crop.y * 100)}</span>
                  <button type="button" aria-label="Clear video crop" onClick={() => setDoc({ ...vid, crop: null })} className="rounded px-1 transition hover:bg-red-500/10 hover:text-[var(--danger)]">✕</button>
                </div>
              ) : (
                <div className="text-[10px] text-[var(--text-faint)]">No crop — full frame.</div>
              )}
              <button
                type="button"
                disabled={busy}
                aria-label="Export storyboard"
                onClick={() =>
                  void (async () => {
                    setBusy(true);
                    try {
                      const out = await exportVideoStoryboard();
                      setMsg(`Storyboard saved to ${out}`);
                    } catch (e) {
                      setMsg(e instanceof Error ? e.message : String(e));
                    } finally {
                      setBusy(false);
                    }
                  })()
                }
                className="w-fit rounded bg-(--fill-1) px-2.5 py-1.5 text-[11.5px] text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)] disabled:opacity-50"
              >
                Export storyboard
              </button>
            </div>
            </div>
            <div className={groupClass("export")}>

            <div id="ed-vsettings" className="flex flex-col gap-2">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">Export settings</div>
              <label className="block">
                <span className="text-[11px] text-[var(--text-secondary)]">Resolution</span>
                <select
                  value={vid.exportHeight ?? "source"}
                  aria-label="Export resolution"
                  className="ui-select mt-1 w-full text-[11.5px]"
                  onChange={(e) => setDoc({ ...vid, exportHeight: e.target.value === "source" ? null : Number(e.target.value) })}
                >
                  <option value="source">Source resolution</option>
                  {[2160, 1080, 720, 480, 360].map((h) => (
                    <option key={h} value={h}>{h}p</option>
                  ))}
                </select>
              </label>
              {<DocSlider label="Quality (CRF)" value={vid.exportCrf} min={14} max={34} step={1} onChange={(v) => setDoc({ ...vid, exportCrf: v })} onCommitStart={commitStart} onCommitEnd={commitEnd} />}
              <div className="text-[10px] leading-4 text-[var(--text-faint)]">Lower CRF = better quality, larger file.</div>
              {<DocSlider label="Fade in (s)" value={vid.fadeInSecs} min={0} max={5} step={0.1} onChange={(v) => setDoc({ ...vid, fadeInSecs: v })} onCommitStart={commitStart} onCommitEnd={commitEnd} />}
              {<DocSlider label="Fade out (s)" value={vid.fadeOutSecs} min={0} max={5} step={0.1} onChange={(v) => setDoc({ ...vid, fadeOutSecs: v })} onCommitStart={commitStart} onCommitEnd={commitEnd} />}
              <div className="flex flex-wrap gap-1">
                <button type="button" aria-pressed={vid.reverse} aria-label="Reverse export" onClick={() => setDoc({ ...vid, reverse: !vid.reverse })} className={`rounded px-2 py-1 text-[11px] transition ${vid.reverse ? "bg-(--fill-2) text-[var(--text-primary)]" : "text-[var(--text-muted)] hover:bg-(--fill-1)"}`}>Reverse</button>
                <button type="button" aria-pressed={vid.muteAudio} aria-label="Mute audio in export" onClick={() => setDoc({ ...vid, muteAudio: !vid.muteAudio })} className={`rounded px-2 py-1 text-[11px] transition ${vid.muteAudio ? "bg-(--fill-2) text-[var(--text-primary)]" : "text-[var(--text-muted)] hover:bg-(--fill-1)"}`}>Mute export</button>
              </div>
            </div>

            <div id="ed-vexport" className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">Export</div>
            <div className="text-[10px] leading-4 text-[var(--text-faint)]">Speed, rotation, flips and caption bake into the exports below.</div>
            <label className="block">
              <span className="text-[11px] text-[var(--text-secondary)]">Speed</span>
              <select
                value={vid.exportSpeed}
                aria-label="Export speed"
                className="ui-select mt-1 w-full text-[11.5px]"
                onChange={(e) => setDoc({ ...vid, exportSpeed: Number(e.target.value) })}
              >
                {[0.5, 1, 1.5, 2].map((s) => (
                  <option key={s} value={s}>{s}×</option>
                ))}
              </select>
            </label>
            <div className="flex flex-wrap gap-1">
              <button type="button" aria-label="Rotate video left" onClick={() => setDoc({ ...vid, rotation: (((vid.rotation - 90) % 360) + 360) % 360 })} className="rounded bg-(--fill-1) px-2 py-1 text-[11px] text-[var(--text-secondary)] transition hover:bg-(--fill-2)">⟲ 90°</button>
              <button type="button" aria-label="Rotate video right" onClick={() => setDoc({ ...vid, rotation: (vid.rotation + 90) % 360 })} className="rounded bg-(--fill-1) px-2 py-1 text-[11px] text-[var(--text-secondary)] transition hover:bg-(--fill-2)">⟳ 90°</button>
              <button type="button" aria-pressed={vid.flipH} aria-label="Flip video horizontally" onClick={() => setDoc({ ...vid, flipH: !vid.flipH })} className={`rounded px-2 py-1 text-[11px] transition ${vid.flipH ? "bg-(--fill-2) text-[var(--text-primary)]" : "text-[var(--text-muted)] hover:bg-(--fill-1)"}`}>Flip H</button>
              <button type="button" aria-pressed={vid.flipV} aria-label="Flip video vertically" onClick={() => setDoc({ ...vid, flipV: !vid.flipV })} className={`rounded px-2 py-1 text-[11px] transition ${vid.flipV ? "bg-(--fill-2) text-[var(--text-primary)]" : "text-[var(--text-muted)] hover:bg-(--fill-1)"}`}>Flip V</button>
              <button type="button" aria-pressed={vid.captionEnabled} aria-label="Toggle caption" onClick={() => setDoc({ ...vid, captionEnabled: !vid.captionEnabled })} className={`rounded px-2 py-1 text-[11px] transition ${vid.captionEnabled ? "bg-(--fill-2) text-[var(--text-primary)]" : "text-[var(--text-muted)] hover:bg-(--fill-1)"}`}>Caption</button>
            </div>
            {vid.captionEnabled && (
              <input
                value={vid.captionText}
                onChange={(e) => setDoc({ ...vid, captionText: e.target.value })}
                placeholder="Caption burned into the export…"
                aria-label="Caption text"
                className="w-full rounded bg-(--fill-1) px-2 py-1.5 text-[11.5px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-faint)]"
              />
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => void saveVideo()}
              className="rounded bg-(--fill-2) px-2.5 py-1.5 text-[11.5px] text-[var(--text-primary)] transition hover:bg-(--fill-3) disabled:opacity-50"
            >
              Export trim (.trimmed.mp4)
            </button>
            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={busy}
                aria-label="Export GIF of trimmed range"
                onClick={() =>
                  void (async () => {
                    setBusy(true);
                    try {
                      const out = await exportVideoGif();
                      setMsg(`GIF saved to ${out}`);
                    } catch (e) {
                      setMsg(e instanceof Error ? e.message : String(e));
                    } finally {
                      setBusy(false);
                    }
                  })()
                }
                className="flex-1 rounded bg-(--fill-1) px-2.5 py-1.5 text-[11.5px] text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)] disabled:opacity-50"
              >
                Export GIF
              </button>
              <button
                type="button"
                disabled={busy || !vid.hasAudio}
                aria-label="Extract audio MP3 of trimmed range"
                title={vid.hasAudio ? undefined : "This video has no audio track"}
                onClick={() =>
                  void (async () => {
                    setBusy(true);
                    try {
                      const out = await exportVideoAudio();
                      setMsg(`Audio saved to ${out}`);
                    } catch (e) {
                      setMsg(e instanceof Error ? e.message : String(e));
                    } finally {
                      setBusy(false);
                    }
                  })()
                }
                className="flex-1 rounded bg-(--fill-1) px-2.5 py-1.5 text-[11.5px] text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)] disabled:opacity-50"
              >
                Extract MP3
              </button>
              <button
                type="button"
                disabled={busy || !vid.hasAudio}
                aria-label="Extract audio WAV of trimmed range"
                title={vid.hasAudio ? undefined : "This video has no audio track"}
                onClick={() =>
                  void (async () => {
                    setBusy(true);
                    try {
                      const out = await exportVideoWav();
                      setMsg(`WAV saved to ${out}`);
                    } catch (e) {
                      setMsg(e instanceof Error ? e.message : String(e));
                    } finally {
                      setBusy(false);
                    }
                  })()
                }
                className="flex-1 rounded bg-(--fill-1) px-2.5 py-1.5 text-[11.5px] text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)] disabled:opacity-50"
              >
                Extract WAV
              </button>
            </div>
            </div>
            <div className="text-[10px] leading-4 text-[var(--text-faint)] break-all">{vid.path}</div>
          </div>
        )}
      </div>

      {msg && (
        <div className="shrink-0 border-t border-(--border) px-3 py-1.5 text-[11px] text-[var(--text-muted)]" role="status">
          {msg}
        </div>
      )}
    </div>
  );
}
