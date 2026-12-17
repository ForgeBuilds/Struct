/*
 * Shared state bridge for the in-app Media Editor.
 *
 * The editor UI (src/components/MediaEditor.tsx) registers an API object
 * here while it is mounted. The agent tools (media_editor_* in agentic.ts)
 * read/apply through the same object, so a human editing by hand and a
 * vision-capable agent editing in the same session always operate on one
 * canvas/timeline. Open requests are broadcast so App.tsx can switch the
 * main view to the editor when an agent (or the user) opens a file there.
 */

export interface ImageAdjustments {
  /** Percent, 100 = neutral. */
  brightness: number;
  contrast: number;
  saturation: number;
  /** Blur radius in px at source scale. */
  blur: number;
  /** 0-100 grayscale mix. */
  grayscale: number;
  /** Hue rotation in degrees (-180..180). */
  hue: number;
  /** 0-100 sepia mix. */
  sepia: number;
  /** 0-100 invert mix. */
  invert: number;
}

export const DEFAULT_ADJUSTMENTS: ImageAdjustments = {
  brightness: 100,
  contrast: 100,
  saturation: 100,
  blur: 0,
  grayscale: 0,
  hue: 0,
  sepia: 0,
  invert: 0,
};

/** Vector overlays drawn on top of the image (all coordinates 0..1). */
export interface ShapeOverlay {
  type: "rect" | "ellipse" | "line" | "arrow";
  /** #rrggbb */
  color: string;
  /** Stroke width as a fraction of image width (rect/ellipse may be filled). */
  size: number;
  filled?: boolean;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** Opaque redaction box: the region is pixelated (block size in px at the
 *  source scale) so private content can be hidden safely. */
export interface Redaction {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Mosaic block size in source pixels (default 14). */
  block?: number;
}

/** All geometry is in fractions (0..1) of the rendered image so the agent
 *  does not need to know pixel sizes to target regions. */
export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface BrushStroke {
  color: string;
  /** Stroke width as a fraction of image width. */
  size: number;
  points: Array<{ x: number; y: number }>;
  /** Eraser stroke: removes brush paint underneath (never the photo). */
  erase?: boolean;
  /** Paint opacity 0..1 (default 1). */
  opacity?: number;
}

export interface TextOverlay {
  text: string;
  /** Anchor point as fractions of image width/height. */
  x: number;
  y: number;
  /** Font size as a fraction of image width. */
  size: number;
  color: string;
}

export interface MediaEditorImageState {
  kind: "image";
  path: string;
  /** Source pixel dimensions. */
  width: number;
  height: number;
  adjustments: ImageAdjustments;
  /** 0 | 90 | 180 | 270 (clockwise). */
  rotation: number;
  flipH: boolean;
  flipV: boolean;
  crop: CropRect | null;
  /** Export width in px (null = source width). */
  resizeWidth: number | null;
  /** 0-100 edge darkening (vignette). */
  vignette: number;
  /** View pan offset in px (dragging the media around its stage). */
  offset: { x: number; y: number };
  strokes: BrushStroke[];
  texts: TextOverlay[];
  /** Exposure multiplier (1 = neutral). */
  exposure: number;
  /** Warmth -100..100 (negative = cooler/blue, positive = warmer/orange). */
  temperature: number;
  /** Tint -100..100 (negative = green, positive = magenta). */
  tint: number;
  /** Unsharp-mask amount 0..5 (0 = off). */
  sharpen: number;
  /** Border width as a fraction of the image width (0 = none). */
  borderWidth: number;
  borderColor: string;
  /** Rounded-corner radius as a fraction of the shorter side (0 = square). */
  cornerRadius: number;
  shapes: ShapeOverlay[];
  redactions: Redaction[];
}

export interface MediaEditorVideoState {
  kind: "video";
  path: string;
  durationSecs: number;
  width?: number;
  height?: number;
  trimStartSecs: number;
  trimEndSecs: number;
  currentSecs: number;
  /** Color adjustments baked into the exported trim (not the preview). */
  adjustments: ImageAdjustments;
  loop: boolean;
  /** 0..1 (ignored while muted in the player). */
  volume: number;
  /** View pan offset in px (dragging the media around its stage). */
  offset: { x: number; y: number };
  /** Export playback speed multiplier (0.5..2). */
  exportSpeed: number;
  /** Export rotation in degrees (0/90/180/270), baked on export only. */
  rotation: number;
  flipH: boolean;
  flipV: boolean;
  captionText: string;
  captionEnabled: boolean;
  hasAudio?: boolean;
  /** Video fade-in/out seconds baked into the export (0 = none). */
  fadeInSecs: number;
  fadeOutSecs: number;
  /** Reverse the trimmed range on export. */
  reverse: boolean;
  /** Export height cap in px (null = keep source resolution). */
  exportHeight: number | null;
  /** x264 quality: lower = better/larger (CRF, default 20). */
  exportCrf: number;
  /** Drop the audio track from exports. */
  muteAudio: boolean;
  /** Optional crop in 0..1 fractions of the source frame. */
  crop: CropRect | null;
  /** Spatial denoise (hqdn3d) on export. */
  denoise: boolean;
  /** Deinterlace (yadif) on export. */
  deinterlace: boolean;
  /** Deshake stabilization on export. */
  stabilize: boolean;
  /** Loudness-normalize the audio on export. */
  normalizeAudio: boolean;
  /** Extra gain in dB applied to the export audio (-20..20). */
  audioVolumeDb: number;
  /** How many times to repeat the trimmed range (1 = once). */
  loopCount: number;
  /** Append the reversed clip (forward + backward). */
  boomerang: boolean;
}

export type MediaEditorState = MediaEditorImageState | MediaEditorVideoState;

export interface MediaEditorOps {
  adjustments?: Partial<ImageAdjustments>;
  rotation?: number;
  flipH?: boolean;
  flipV?: boolean;
  crop?: CropRect | null;
  resizeWidth?: number | null;
  addStroke?: BrushStroke;
  addText?: TextOverlay;
  clearStrokes?: boolean;
  clearTexts?: boolean;
  reset?: boolean;
  undo?: boolean;
  vignette?: number;
  exposure?: number;
  temperature?: number;
  tint?: number;
  sharpen?: number;
  borderWidth?: number;
  borderColor?: string;
  cornerRadius?: number;
  addShape?: ShapeOverlay;
  addRedaction?: Redaction;
  deleteTextIndex?: number;
  deleteShapeIndex?: number;
  clearShapes?: boolean;
  clearRedactions?: boolean;
  fadeInSecs?: number;
  fadeOutSecs?: number;
  reverse?: boolean;
  exportHeight?: number | null;
  exportCrf?: number;
  muteAudio?: boolean;
  videoCrop?: CropRect | null;
  denoise?: boolean;
  deinterlace?: boolean;
  stabilize?: boolean;
  normalizeAudio?: boolean;
  audioVolumeDb?: number;
  loopCount?: number;
  boomerang?: boolean;
  /** Export a full-size storyboard (contact sheet) of the trimmed range. */
  exportStoryboard?: boolean;
  trimStartSecs?: number;
  trimEndSecs?: number;
  seekSecs?: number;
  /** View pan offset in px (drag the media around its stage). */
  offset?: { x: number; y: number };
  loop?: boolean;
  volume?: number;
  exportSpeed?: number;
  captionText?: string;
  captionEnabled?: boolean;
  /** Save the frame at the (new) playhead as a JPEG next to the video. */
  extractFrame?: boolean;
  /** Write the current edit to a NEW file (<name>.edited… / .trimmed…) and
   *  report its path. Never overwrites the source. */
  exportFile?: boolean;
}

export interface MediaEditorApi {
  open(path: string): Promise<MediaEditorState>;
  getState(): MediaEditorState | null;
  /** Rendered image (canvas) or current video frame, as a data URL. */
  snapshotDataUrl(): Promise<string | null>;
  applyOps(ops: MediaEditorOps): Promise<{ state: MediaEditorState; exportedPath?: string }>;
  /** Write the current edit to a NEW file next to the source; returns its path. */
  exportFile(): Promise<string>;
}

let api: MediaEditorApi | null = null;
const openListeners = new Set<(path: string) => void>();
let pendingPath: string | null = null;

export function registerMediaEditorApi(next: MediaEditorApi | null): void {
  api = next;
}

export function getMediaEditorApi(): MediaEditorApi | null {
  return api;
}

export function isMediaEditorOpen(): boolean {
  return api !== null && api.getState() !== null;
}

/** Ask the UI to show the editor and load this file there. */
export function requestOpenMediaEditor(path: string): void {
  pendingPath = path;
  for (const cb of [...openListeners]) {
    try {
      cb(path);
    } catch {
      /* a broken listener must not block the others */
    }
  }
}

/** Subscribe to open requests (App view-switch + the editor itself). */
export function subscribeMediaEditorOpen(cb: (path: string) => void): () => void {
  openListeners.add(cb);
  return () => {
    openListeners.delete(cb);
  };
}

/** Consume (once) a path requested before the editor mounted. */
export function consumePendingMediaPath(): string | null {
  const p = pendingPath;
  pendingPath = null;
  return p;
}
