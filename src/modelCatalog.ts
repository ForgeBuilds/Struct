/*
 * Author: madhusudhan
 * Check the LICENSE in the GitHub repo (https://github.com/Lumorix-studios/Struct) for more information on permissions to use this code.
 */

/**
 * Curated catalogue for the local model library.
 *
 * Every entry points at a real Hugging Face repository that publishes
 * single-file GGUF weights, so "Download" is one click: the native side lists
 * the repo, picks the requested quantization and streams it to disk.
 *
 * `approxSizeBytes` is only used for the size badge and the first-pass fit
 * estimate. The exact file size comes back from Hugging Face when the download
 * starts, and that is what the server-side RAM/disk check uses.
 */
import type { BrandKey } from "./brandIcons";

export type ModelTier = "tiny" | "small" | "medium" | "large";

export interface CatalogModel {
  /** Stable id used for React keys and for "is this downloading" checks. */
  id: string;
  /** The real model name, e.g. "Llama 3.2 3B Instruct". */
  name: string;
  /** Who publishes the weights, e.g. "Meta". */
  publisher: string;
  /** Brand mark to show, when Simple Icons has one. */
  brand?: BrandKey;
  /** Parameter count as displayed, e.g. "3B". */
  params: string;
  /** Native context window in tokens. */
  contextTokens: number;
  /** Hugging Face repository id (`owner/model`). */
  repoId: string;
  /** Quantization requested by default. */
  preferredQuant: string;
  approxSizeBytes: number;
  license: string;
  /** One line about what the model is good at. */
  blurb: string;
  tier: ModelTier;
  tags: string[];
}

const GiB = 1024 ** 3;

function model(entry: Omit<CatalogModel, "tier">): CatalogModel {
  const tier: ModelTier =
    entry.approxSizeBytes < 2 * GiB
      ? "tiny"
      : entry.approxSizeBytes < 5 * GiB
        ? "small"
        : entry.approxSizeBytes < 10 * GiB
          ? "medium"
          : "large";
  return { ...entry, tier };
}

export const MODEL_CATALOG: CatalogModel[] = [
  model({
    id: "llama-3.2-1b",
    name: "Llama 3.2 1B Instruct",
    publisher: "Meta",
    brand: "meta",
    params: "1B",
    contextTokens: 131072,
    repoId: "bartowski/Llama-3.2-1B-Instruct-GGUF",
    preferredQuant: "Q4_K_M",
    approxSizeBytes: 0.75 * GiB,
    license: "Llama 3.2 Community",
    blurb: "Tiny and quick. Good for short chats and drafting on modest laptops.",
    tags: ["fast", "low memory", "chat"],
  }),
  model({
    id: "llama-3.2-3b",
    name: "Llama 3.2 3B Instruct",
    publisher: "Meta",
    brand: "meta",
    params: "3B",
    contextTokens: 131072,
    repoId: "bartowski/Llama-3.2-3B-Instruct-GGUF",
    preferredQuant: "Q4_K_M",
    approxSizeBytes: 1.88 * GiB,
    license: "Llama 3.2 Community",
    blurb: "The best all-rounder for 8 GB machines. Solid writing and reasoning.",
    tags: ["balanced", "chat", "recommended"],
  }),
  model({
    id: "llama-3.1-8b",
    name: "Llama 3.1 8B Instruct",
    publisher: "Meta",
    brand: "meta",
    params: "8B",
    contextTokens: 131072,
    repoId: "bartowski/Meta-Llama-3.1-8B-Instruct-GGUF",
    preferredQuant: "Q4_K_M",
    approxSizeBytes: 4.58 * GiB,
    license: "Llama 3.1 Community",
    blurb: "Strong general assistant when you have 16 GB of RAM or more.",
    tags: ["quality", "chat", "reasoning"],
  }),
  model({
    id: "gemma-3-4b",
    name: "Gemma 3 4B IT",
    publisher: "Google",
    brand: "google",
    params: "4B",
    contextTokens: 131072,
    repoId: "bartowski/google_gemma-3-4b-it-GGUF",
    preferredQuant: "Q4_K_M",
    approxSizeBytes: 2.32 * GiB,
    license: "Gemma",
    blurb: "Google's compact instruct model with a very long context window.",
    tags: ["long context", "chat"],
  }),
  model({
    id: "gemma-3-12b",
    name: "Gemma 3 12B IT",
    publisher: "Google",
    brand: "google",
    params: "12B",
    contextTokens: 131072,
    repoId: "bartowski/google_gemma-3-12b-it-GGUF",
    preferredQuant: "Q4_K_M",
    approxSizeBytes: 6.8 * GiB,
    license: "Gemma",
    blurb: "Noticeably better reasoning than the 4B, if your machine can hold it.",
    tags: ["quality", "long context"],
  }),
  model({
    id: "qwen2.5-7b",
    name: "Qwen2.5 7B Instruct",
    publisher: "Alibaba",
    brand: "qwen",
    params: "7B",
    contextTokens: 32768,
    repoId: "bartowski/Qwen2.5-7B-Instruct-GGUF",
    preferredQuant: "Q4_K_M",
    approxSizeBytes: 4.36 * GiB,
    license: "Apache 2.0",
    blurb: "Multilingual and reliable at structured answers. A great default.",
    tags: ["multilingual", "chat", "recommended"],
  }),
  model({
    id: "qwen2.5-coder-7b",
    name: "Qwen2.5 Coder 7B Instruct",
    publisher: "Alibaba",
    brand: "qwen",
    params: "7B",
    contextTokens: 32768,
    repoId: "bartowski/Qwen2.5-Coder-7B-Instruct-GGUF",
    preferredQuant: "Q4_K_M",
    approxSizeBytes: 4.36 * GiB,
    license: "Apache 2.0",
    blurb: "Tuned for code completion, review and explanation.",
    tags: ["code", "recommended"],
  }),
  model({
    id: "qwen2.5-14b",
    name: "Qwen2.5 14B Instruct",
    publisher: "Alibaba",
    brand: "qwen",
    params: "14B",
    contextTokens: 32768,
    repoId: "bartowski/Qwen2.5-14B-Instruct-GGUF",
    preferredQuant: "Q4_K_M",
    approxSizeBytes: 8.37 * GiB,
    license: "Apache 2.0",
    blurb: "High quality for 32 GB workstations. Slower on CPU-only machines.",
    tags: ["quality", "multilingual"],
  }),
  model({
    id: "qwen3-8b",
    name: "Qwen3 8B",
    publisher: "Alibaba",
    brand: "qwen",
    params: "8B",
    contextTokens: 40960,
    repoId: "bartowski/Qwen_Qwen3-8B-GGUF",
    preferredQuant: "Q4_K_M",
    approxSizeBytes: 4.68 * GiB,
    license: "Apache 2.0",
    blurb: "Reasoning mode plus a fast non-thinking mode in one model.",
    tags: ["reasoning", "chat"],
  }),
  model({
    id: "deepseek-r1-7b",
    name: "DeepSeek R1 Distill Qwen 7B",
    publisher: "DeepSeek",
    brand: "deepseek",
    params: "7B",
    contextTokens: 32768,
    repoId: "bartowski/DeepSeek-R1-Distill-Qwen-7B-GGUF",
    preferredQuant: "Q4_K_M",
    approxSizeBytes: 4.36 * GiB,
    license: "MIT",
    blurb: "Step-by-step reasoning distilled into a size that fits a laptop.",
    tags: ["reasoning", "math"],
  }),
  model({
    id: "mistral-7b",
    name: "Mistral 7B Instruct v0.3",
    publisher: "Mistral AI",
    brand: "mistralai",
    params: "7B",
    contextTokens: 32768,
    repoId: "bartowski/Mistral-7B-Instruct-v0.3-GGUF",
    preferredQuant: "Q4_K_M",
    approxSizeBytes: 4.07 * GiB,
    license: "Apache 2.0",
    blurb: "A dependable, widely supported instruct model.",
    tags: ["chat"],
  }),
  model({
    id: "mistral-nemo-12b",
    name: "Mistral Nemo 12B Instruct",
    publisher: "Mistral AI",
    brand: "mistralai",
    params: "12B",
    contextTokens: 131072,
    repoId: "bartowski/Mistral-Nemo-Instruct-2407-GGUF",
    preferredQuant: "Q4_K_M",
    approxSizeBytes: 6.96 * GiB,
    license: "Apache 2.0",
    blurb: "Long context and strong multilingual output for larger machines.",
    tags: ["long context", "multilingual"],
  }),
  model({
    id: "phi-4-mini",
    name: "Phi-4 Mini Instruct",
    publisher: "Microsoft",
    params: "3.8B",
    contextTokens: 131072,
    repoId: "bartowski/microsoft_Phi-4-mini-instruct-GGUF",
    preferredQuant: "Q4_K_M",
    approxSizeBytes: 2.32 * GiB,
    license: "MIT",
    blurb: "Small model with unusually good math and instruction following.",
    tags: ["math", "small"],
  }),
  model({
    id: "smollm2-1.7b",
    name: "SmolLM2 1.7B Instruct",
    publisher: "Hugging Face",
    brand: "huggingface",
    params: "1.7B",
    contextTokens: 8192,
    repoId: "bartowski/SmolLM2-1.7B-Instruct-GGUF",
    preferredQuant: "Q4_K_M",
    approxSizeBytes: 0.98 * GiB,
    license: "Apache 2.0",
    blurb: "Barely a gigabyte. Runs on almost anything, including old laptops.",
    tags: ["tiny", "fast"],
  }),
];

/** Tier labels used by the filter chips. */
export const TIER_LABELS: Record<ModelTier, string> = {
  tiny: "Under 2 GB",
  small: "2–5 GB",
  medium: "5–10 GB",
  large: "Over 10 GB",
};

export type FitStatus = "ok" | "tight" | "risky" | "impossible" | "unknown";

export interface FitEstimate {
  status: FitStatus;
  canRun: boolean;
  reason: string | null;
  requiredRamBytes: number;
}

interface HardwareFacts {
  ramBytes: number;
  freeRamBytes: number;
  freeDiskBytes: number;
  supportedArch: boolean;
}

/**
 * Badge-quality version of the native fit estimate.
 *
 * The native module runs the authoritative check when a download starts; this
 * mirror exists so the library can label every card before anything is
 * fetched. Keep the two in sync (`electron/llamacpp.cjs` → `estimateFit`).
 */
export function estimateFit(
  fileSize: number,
  hardware: HardwareFacts | null,
  contextLength = 4096,
): FitEstimate {
  const size = Number(fileSize) || 0;
  const totalRam = Number(hardware?.ramBytes) || 0;
  const reservedRam = Math.max(2 * 1024 ** 3, totalRam * 0.15);
  const usableRam = Math.max(0, totalRam - reservedRam);
  const ram = Math.max(Number(hardware?.freeRamBytes) || 0, usableRam);
  const disk = Number(hardware?.freeDiskBytes) || 0;
  const context = Math.max(2048, contextLength || 4096);
  const requiredRamBytes = Math.ceil(size * 1.2 + context * 1024 * 4);

  if (!size || !ram || !disk || !hardware) {
    return {
      status: "unknown",
      canRun: true,
      reason: "Hardware or file-size information is unavailable.",
      requiredRamBytes,
    };
  }
  if (hardware.supportedArch === false) {
    return {
      status: "impossible",
      canRun: false,
      reason: "llama.cpp CPU runtime requires a 64-bit x64 or arm64 system.",
      requiredRamBytes,
    };
  }
  if (disk < size * 1.05) {
    return {
      status: "impossible",
      canRun: false,
      reason: "There is not enough free disk space for this model.",
      requiredRamBytes,
    };
  }
  if (ram < size) {
    return {
      status: "impossible",
      canRun: false,
      reason: "The model weights exceed available system memory.",
      requiredRamBytes,
    };
  }
  if (ram < requiredRamBytes) {
    return {
      status: "risky",
      canRun: true,
      reason: "May exhaust memory with a long context. Try a smaller quantization.",
      requiredRamBytes,
    };
  }
  if (ram < requiredRamBytes * 1.35) {
    return {
      status: "tight",
      canRun: true,
      reason: "Should run, but close other memory-heavy apps first.",
      requiredRamBytes,
    };
  }
  return { status: "ok", canRun: true, reason: null, requiredRamBytes };
}

/** Short label for a fit badge. */
export const FIT_LABELS: Record<FitStatus, string> = {
  ok: "Runs well",
  tight: "Runs, tight",
  risky: "May be slow",
  impossible: "Too large",
  unknown: "Unknown",
};

/** Case-insensitive match against name, publisher, tags and repo id. */
export function matchesQuery(entry: CatalogModel, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return [entry.name, entry.publisher, entry.repoId, ...entry.tags]
    .join(" ")
    .toLowerCase()
    .includes(needle);
}

/**
 * Pick the file to download from a repository listing. Falls back to the
 * smallest sensible file when the requested quantization is not published.
 */
export function chooseFile<
  T extends { quant: string | null; size: number },
>(files: T[], preferredQuant: string): T | null {
  if (files.length === 0) return null;
  const exact = files.find((file) => file.quant?.toUpperCase() === preferredQuant.toUpperCase());
  if (exact) return exact;
  const family = files.find((file) => file.quant?.toUpperCase().startsWith("Q4"));
  if (family) return family;
  return files[0];
}

/** The largest model that comfortably fits, used for the "Recommended" pick. */
export function recommendModel(entries: CatalogModel[], ramBytes: number): CatalogModel | null {
  const budget = Math.max(0, ramBytes - Math.max(2 * GiB, ramBytes * 0.15));
  const fitting = entries
    .filter((entry) => entry.approxSizeBytes <= budget)
    .sort((a, b) => b.approxSizeBytes - a.approxSizeBytes);
  return fitting[0] ?? null;
}
