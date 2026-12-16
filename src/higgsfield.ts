/*
 * Higgsfield API for Struct's agent — one API key, async generation jobs.
 *
 * The user creates an API key in the Higgsfield console
 * (https://open.higgsfield.ai), tops up the USD balance, and pastes the key
 * in the PlugIns panel. Requests are submitted to a model endpoint, return a
 * request_id immediately, and are polled via GET /requests/{id}/status until
 * they complete (outputs arrive as URLs). Failed generations are not billed
 * by Higgsfield.
 *
 * Shape mirrors src/gmail.ts: a small credential store plus thin API helpers
 * that agentic.ts's executor calls.
 */

import { invoke } from "./native";
import { providerFetch } from "./providerConnection";
import { deletePluginData, savePluginDataIfSignedIn } from "./lib/pluginCloud";

export interface HiggsfieldClientConfig {
  apiKey: string;
}

type HiggsfieldStore = HiggsfieldClientConfig;

const STORE_KEY = "neochat.higgsfield.v1";
const API_BASE = "https://api.higgsfield.ai";

let memCreds: HiggsfieldClientConfig | null = null;

export function setHiggsfieldClientConfig(cfg: HiggsfieldClientConfig | null): void {
  const apiKey = cfg ? cfg.apiKey.trim() : "";
  memCreds = apiKey ? { apiKey } : null;
}

export function hasHiggsfieldClientConfig(): boolean {
  if (memCreds) return true;
  const stored = loadStore();
  if (stored) {
    memCreds = stored;
    return true;
  }
  return false;
}

export function higgsfieldAccountData(): HiggsfieldStore | null {
  return memCreds ?? loadStore();
}

function loadStore(): HiggsfieldStore | null {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<HiggsfieldStore>;
    const apiKey = typeof parsed.apiKey === "string" ? parsed.apiKey.trim() : "";
    return apiKey ? { apiKey } : null;
  } catch {
    return null;
  }
}

function saveStore(s: HiggsfieldStore): void {
  localStorage.setItem(STORE_KEY, JSON.stringify(s));
}

function creds(): HiggsfieldStore {
  if (memCreds) return memCreds;
  const stored = loadStore();
  if (stored) {
    memCreds = stored;
    return stored;
  }
  throw new Error(
    "Higgsfield is not connected. Open Settings → PlugIns → Higgsfield, paste an API key from https://open.higgsfield.ai, and connect.",
  );
}

export function disconnectHiggsfield(): void {
  try {
    localStorage.removeItem(STORE_KEY);
  } catch {
    /* storage unavailable — treat as disconnected */
  }
  memCreds = null;
  void deletePluginData("higgsfield").catch((e) =>
    console.warn("Could not remove Higgsfield from account:", e),
  );
}

/** Restore a previously synced connection after account sign-in. */
export function restoreHiggsfield(value: unknown): void {
  const parsed = value as Partial<HiggsfieldStore> | null;
  if (parsed && typeof parsed.apiKey === "string" && parsed.apiKey.trim()) {
    const stored = { apiKey: parsed.apiKey.trim() };
    memCreds = stored;
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(stored));
    } catch {
      /* memory only */
    }
    return;
  }
  memCreds = null;
  try {
    localStorage.removeItem(STORE_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * Persist an API key. There is no cheap "whoami" endpoint to validate
 * against, so the key is stored as-is; the first generation surfaces any
 * auth/balance error from the API itself.
 */
export async function connectHiggsfield(apiKey: string): Promise<void> {
  const key = apiKey.trim();
  if (!key) throw new Error("Paste your Higgsfield API key — create one at https://open.higgsfield.ai.");
  const store: HiggsfieldStore = { apiKey: key };
  saveStore(store);
  await savePluginDataIfSignedIn("higgsfield", store);
  memCreds = store;
}

/* ── Generation jobs ─────────────────────────────────────────────────────── */

export type HiggsfieldModelId = "soul" | "kling-pro-t2v" | "kling-pro-i2v" | "kling-std-i2v";

export interface HiggsfieldModel {
  id: HiggsfieldModelId;
  endpoint: string;
  kind: "image" | "video";
  label: string;
  description: string;
}

/** Verified against the published Higgsfield OpenAPI spec (docs.higgsfield.ai). */
export const HIGGSFIELD_MODELS: Record<HiggsfieldModelId, HiggsfieldModel> = {
  soul: {
    id: "soul",
    endpoint: "/higgsfield-ai/soul/standard",
    kind: "image",
    label: "Soul (image)",
    description: "Text-to-image. Params: prompt, num_images (1-4), resolution 2K|4K, aspect_ratio.",
  },
  "kling-pro-t2v": {
    id: "kling-pro-t2v",
    endpoint: "/kling-video/v2.5-turbo/pro/text-to-video",
    kind: "video",
    label: "Kling 2.5 Turbo Pro (text-to-video)",
    description: "Text-to-video. Params: prompt, duration (5|10), cfg_scale, negative_prompt.",
  },
  "kling-pro-i2v": {
    id: "kling-pro-i2v",
    endpoint: "/kling-video/v2.5-turbo/pro/image-to-video",
    kind: "video",
    label: "Kling 2.5 Turbo Pro (image-to-video)",
    description: "Animate a still image. Params: prompt, image_url (http(s) URL), duration (5|10).",
  },
  "kling-std-i2v": {
    id: "kling-std-i2v",
    endpoint: "/kling-video/v2.5-turbo/standard/image-to-video",
    kind: "video",
    label: "Kling 2.5 Turbo Standard (image-to-video)",
    description: "Cheaper image-to-video. Params: prompt, image_url, duration (5|10).",
  },
};

export type HiggsfieldJobStatus = "queued" | "in_progress" | "completed" | "failed" | "nsfw" | "canceled";

export interface HiggsfieldJob {
  requestId: string;
  model: HiggsfieldModelId;
  status: HiggsfieldJobStatus;
  kind: "image" | "video";
  imageUrls: string[];
  videoUrl?: string;
  error?: string;
  /** ISO timestamp after which Higgsfield deletes outputs — download promptly. */
  expiresAt?: string;
}

interface WireStatus {
  status?: string;
  request_id?: string;
  status_url?: string;
  cancel_url?: string;
  error?: string | null;
  images?: Array<{ url?: string }>;
  video?: { url?: string } | null;
  expires_at?: string | null;
}

const jobs = new Map<string, HiggsfieldJob>();

function toJob(model: HiggsfieldModelId, wire: WireStatus, known?: HiggsfieldJob): HiggsfieldJob {
  const job: HiggsfieldJob = {
    requestId: wire.request_id ?? known?.requestId ?? "",
    model,
    status: (wire.status as HiggsfieldJobStatus) ?? known?.status ?? "queued",
    kind: HIGGSFIELD_MODELS[model].kind,
    imageUrls: (wire.images ?? []).map((i) => i.url ?? "").filter(Boolean),
    videoUrl: wire.video?.url ?? known?.videoUrl,
    error: wire.error ?? undefined,
    expiresAt: wire.expires_at ?? known?.expiresAt,
  };
  if (known && job.imageUrls.length === 0 && known.imageUrls.length > 0) {
    job.imageUrls = known.imageUrls;
  }
  if (job.requestId) jobs.set(job.requestId, job);
  return job;
}

async function apiFetch(path: string, init: RequestInit): Promise<WireStatus> {
  const { apiKey } = creds();
  const res = await providerFetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: apiKey,
      "Content-Type": "application/json",
      ...((init.headers as Record<string, string> | undefined) ?? {}),
    },
  });
  const text = await res.text().catch(() => "");
  let json: WireStatus & { detail?: string } = {};
  try {
    json = text ? (JSON.parse(text) as typeof json) : {};
  } catch {
    /* non-JSON error body */
  }
  if (!res.ok) {
    const detail = json.detail ?? text.trim().slice(0, 300);
    throw new Error(
      `Higgsfield API error (${res.status})${detail ? `: ${detail}` : ""}` +
        (res.status === 401 || res.status === 403
          ? " — check the API key in Settings → PlugIns → Higgsfield."
          : res.status === 402
            ? " — the Higgsfield API balance may be empty; top up at https://open.higgsfield.ai."
            : ""),
    );
  }
  return json;
}

/** Submit a generation; returns immediately with status "queued". */
export async function submitGeneration(
  model: HiggsfieldModelId,
  params: Record<string, unknown>,
): Promise<HiggsfieldJob> {
  const spec = HIGGSFIELD_MODELS[model];
  const wire = await apiFetch(spec.endpoint, {
    method: "POST",
    body: JSON.stringify(params),
  });
  return toJob(model, wire);
}

/** Poll one job once and refresh the cached record. */
export async function jobStatus(requestId: string): Promise<HiggsfieldJob> {
  const known = jobs.get(requestId);
  const wire = await apiFetch(`/requests/${encodeURIComponent(requestId)}/status`, {
    method: "GET",
  });
  return toJob(known?.model ?? "kling-pro-t2v", wire, known);
}

export function isTerminal(status: HiggsfieldJobStatus): boolean {
  return status === "completed" || status === "failed" || status === "nsfw" || status === "canceled";
}

/**
 * Poll until the job finishes or the timeout elapses. On timeout the job is
 * returned still-running (not an error) so the caller can report the
 * request_id and check again later with higgsfield_job_status.
 */
export async function waitForJob(
  requestId: string,
  opts: { timeoutMs?: number; intervalMs?: number; onPoll?: (job: HiggsfieldJob) => void } = {},
): Promise<HiggsfieldJob> {
  const timeoutMs = opts.timeoutMs ?? 240_000;
  const intervalMs = opts.intervalMs ?? 4_000;
  const deadline = Date.now() + timeoutMs;
  let job = await jobStatus(requestId);
  opts.onPoll?.(job);
  while (!isTerminal(job.status) && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, intervalMs));
    job = await jobStatus(requestId);
    opts.onPoll?.(job);
  }
  return job;
}

/** Download a remote file into <workspace>/generated/ (falls back to the temp download path). */
export async function downloadToWorkspace(
  url: string,
  workspaceRoot: string | null | undefined,
  prefix: string,
): Promise<string> {
  const tempPath = await invoke<string>("download_file", { url });
  if (!workspaceRoot) return tempPath;
  let base = "media";
  try {
    base = decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "media");
  } catch {
    /* keep default */
  }
  if (!/^[A-Za-z0-9._-]+$/.test(base)) base = "media";
  const root = workspaceRoot.replace(/[\\/]+$/, "");
  const sep = root.includes("\\") ? "\\" : "/";
  const dest = `${root}${sep}generated${sep}${prefix}-${Date.now()}-${base}`;
  try {
    await invoke("fs_copy_file", { path: tempPath, newPath: dest });
    return dest;
  } catch {
    return tempPath;
  }
}

/** Fetch a small remote image as a data URL (for attaching to vision models). */
export async function fetchAsDataUrl(url: string): Promise<string | null> {
  try {
    const res = await providerFetch(url, { method: "GET" });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (blob.size > 8 * 1024 * 1024) return null;
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("could not read image"));
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export function cachedJob(requestId: string): HiggsfieldJob | undefined {
  return jobs.get(requestId);
}
