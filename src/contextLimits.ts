/*
 * Context-window limits, from real data first.
 *
 * A guessed context size makes the usage badge lie, so the order is:
 *   1. runtime    — Ollama/llama.cpp: what we actually request (num_ctx /
 *                   --ctx-size), clamped to the model's real max from
 *                   Ollama's /api/show when it reports one.
 *   2. provider   — the provider's own /models listing when it exposes a
 *                   context length (OpenRouter does: context_length).
 *   3. catalog    — the bundled local-model catalog (modelCatalog.ts).
 *   4. estimate   — the family heuristic table, always labelled as such in
 *                   the UI (never silently presented as fact).
 *
 * Provider answers are cached (localStorage, 7 days) so the badge does not
 * re-fetch on every render.
 */

import { providerFetch } from "./providerConnection";
import { MODEL_CATALOG } from "./modelCatalog";
import type { AISettings } from "./types";

export interface ContextLimitInfo {
  limit: number;
  source: "runtime" | "provider" | "catalog" | "estimate";
  /** Human-readable provenance for tooltips. */
  detail?: string;
}

/** Known context-window sizes by model-family substring (LAST resort only). */
const HEURISTIC: Array<[string, number]> = [
  ["gpt-4o", 128000],
  ["gpt-4.1", 1000000],
  ["gpt-4-turbo", 128000],
  ["gpt-5", 400000],
  ["o1", 200000],
  ["o3", 200000],
  ["o4", 200000],
  ["claude", 200000],
  ["gemini", 1048576],
  ["deepseek", 65536],
  ["qwen3", 131072],
  ["qwen", 32768],
  ["mistral", 32768],
  ["grok", 131072],
  ["llama-4", 1000000],
  ["llama", 131072],
  ["kimi", 262144],
  ["glm", 131072],
  ["minimax", 1048576],
];

const CACHE_KEY = "neo.context-limits.v1";
const CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

type CacheEntries = Record<string, { limit: number; at: number }>;

function cacheKey(s: AISettings): string {
  return `${s.provider}|${s.baseUrl}|${s.model}`;
}

function loadCache(): CacheEntries {
  try {
    const parsed = JSON.parse(localStorage.getItem(CACHE_KEY) ?? "{}") as unknown;
    return parsed && typeof parsed === "object" ? (parsed as CacheEntries) : {};
  } catch {
    return {};
  }
}

function saveCache(cache: CacheEntries): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    /* storage unavailable: in-memory caller still gets the value */
  }
}

function cachedLimit(s: AISettings): ContextLimitInfo | null {
  const hit = loadCache()[cacheKey(s)];
  if (!hit || typeof hit.limit !== "number" || Date.now() - hit.at > CACHE_MAX_AGE_MS) return null;
  return { limit: hit.limit, source: "provider", detail: "cached from the provider's model listing" };
}

function heuristic(s: AISettings): ContextLimitInfo {
  const m = (s.model || "").toLowerCase();
  for (const [key, limit] of HEURISTIC) {
    if (m.includes(key)) {
      return { limit, source: "estimate", detail: `estimated from the "${key}" model family` };
    }
  }
  return { limit: 128000, source: "estimate", detail: "no known model match — estimated at 128k" };
}

function catalogLimit(s: AISettings): ContextLimitInfo | null {
  const entry = MODEL_CATALOG.find((e) => s.model && (e.id === s.model || s.model.includes(e.id)));
  if (entry) {
    return { limit: entry.contextTokens, source: "catalog", detail: "from the bundled model catalog" };
  }
  return null;
}

function runtimeLimit(s: AISettings): ContextLimitInfo | null {
  if (s.provider !== "ollama" && s.provider !== "llamacpp") return null;
  const requested = s.localContextTokens && s.localContextTokens > 0 ? s.localContextTokens : 4096;
  return {
    limit: requested,
    source: "runtime",
    detail: `requested from the local runtime (${requested >= 1000 ? `${Math.round(requested / 1000)}k` : requested} ctx)`,
  };
}

function modelContextLength(modelInfo: Record<string, unknown> | undefined): number | null {
  if (!modelInfo) return null;
  let best: number | null = null;
  for (const [key, value] of Object.entries(modelInfo)) {
    if (!key.endsWith(".context_length")) continue;
    const n = Number(value);
    if (Number.isFinite(n) && n > 0 && (best === null || n > best)) best = n;
  }
  return best;
}

async function fetchOllamaModelMax(s: AISettings): Promise<number | null> {
  try {
    const res = await providerFetch(`${s.baseUrl.replace(/\/+$/, "")}/api/show`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: s.model }),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { model_info?: Record<string, unknown> };
    return modelContextLength(json.model_info);
  } catch {
    return null;
  }
}

const CONTEXT_FIELDS = [
  "context_length",
  "context_window",
  "max_context_length",
  "max_input_tokens",
] as const;

async function fetchProviderContext(s: AISettings): Promise<number | null> {
  if (!s.baseUrl || !/^https?:\/\//.test(s.baseUrl)) return null;
  try {
    const res = await providerFetch(`${s.baseUrl.replace(/\/+$/, "")}/models`, {
      method: "GET",
      headers: s.apiKey ? { Authorization: `Bearer ${s.apiKey}` } : {},
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { data?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>;
    const list = Array.isArray(json) ? json : json.data;
    if (!Array.isArray(list)) return null;
    const target = (s.model || "").toLowerCase();
    const entry =
      list.find((m) => String(m.id ?? "").toLowerCase() === target) ??
      list.find((m) => target && String(m.id ?? "").toLowerCase().endsWith(`/${target}`));
    if (!entry) return null;
    for (const field of CONTEXT_FIELDS) {
      const n = Number(entry[field]);
      if (Number.isFinite(n) && n > 0) return n;
    }
    const top = entry.top_provider as Record<string, unknown> | undefined;
    const nested = Number(top?.context_length);
    return Number.isFinite(nested) && nested > 0 ? nested : null;
  } catch {
    return null;
  }
}

/** Fast, synchronous answer for the first paint (cache → runtime → catalog → estimate). */
export function quickContextLimit(s: AISettings): ContextLimitInfo {
  const runtime = runtimeLimit(s);
  if (runtime) return runtime;
  return cachedLimit(s) ?? catalogLimit(s) ?? heuristic(s);
}

/**
 * Authoritative answer: quick value first, then the provider's real data when
 * it can be fetched. Local runtimes are clamped to the model's true maximum
 * so a 32k model never shows a 128k window.
 */
export async function resolveContextLimit(s: AISettings): Promise<ContextLimitInfo> {
  if (s.provider === "ollama") {
    const requested = s.localContextTokens && s.localContextTokens > 0 ? s.localContextTokens : 4096;
    const modelMax = await fetchOllamaModelMax(s);
    if (modelMax) {
      const effective = Math.min(requested, modelMax);
      return {
        limit: effective,
        source: "provider",
        detail:
          effective < requested
            ? `requested ${requested}, clamped to the model's real maximum ${modelMax}`
            : `model reports a ${modelMax} context window; using ${effective}`,
      };
    }
    return runtimeLimit(s) ?? heuristic(s);
  }
  if (s.provider === "llamacpp") return runtimeLimit(s) ?? heuristic(s);

  const fetched = await fetchProviderContext(s);
  if (fetched) {
    const cache = loadCache();
    cache[cacheKey(s)] = { limit: fetched, at: Date.now() };
    saveCache(cache);
    return { limit: fetched, source: "provider", detail: "reported by the provider's model listing" };
  }
  return cachedLimit(s) ?? catalogLimit(s) ?? heuristic(s);
}

/** Short label for the badge's tooltip. */
export function contextLimitLabel(info: ContextLimitInfo): string {
  switch (info.source) {
    case "runtime":
      return `Context window: ${info.detail ?? "local runtime setting"}.`;
    case "provider":
      return `Context window: ${info.detail ?? "from the provider"}.`;
    case "catalog":
      return `Context window: ${info.detail ?? "from the model catalog"}.`;
    default:
      return `Context window: ${info.detail ?? "estimated"} — the provider does not publish one, so this is an estimate.`;
  }
}
