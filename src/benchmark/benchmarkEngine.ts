/**
 * Benchmark engine for the standalone benchmark GUI (`benchmark.html`).
 *
 * Generates synthetic agent sessions (or accepts a pasted message history),
 * then replays them through several history strategies and measures:
 *  - tokens actually resent to the provider on the final turn,
 *  - cumulative tokens billed across the whole session (every round resends
 *    the history, so a strategy's real cost is the area under that curve),
 *  - wall-clock time of the transform itself,
 *  - estimated input-token cost at a user-supplied price.
 *
 * "Struct" strategies call the real functions from `src/historyCompaction.ts`
 * in the same order `App.tsx` uses them (conserve, then compact). The other
 * strategies are deliberately simple baselines that stand in for how a naive
 * agent loop behaves; they are emulations, not measurements of any specific
 * third-party product.
 */

import {
  compactHistory,
  conserveAgentHistory,
  estimateHistoryTokens,
} from "../historyCompaction";
import type { Message } from "../types";

export interface BenchConfig {
  turns: number;
  toolChars: number;
  replyChars: number;
  contextChars: number;
  duplicateRate: number; // 0..1 — chance a tool result repeats the previous one
  imageRate: number; // 0..1 — chance a turn carries a screenshot (1 ≈ 1200 tokens)
  contextWindow: number; // tokens
  pricePerMillion: number; // USD per 1M input tokens
  iterations: number; // timing repetitions on the final history
}

export const DEFAULT_BENCH_CONFIG: BenchConfig = {
  turns: 60,
  toolChars: 4000,
  replyChars: 1200,
  contextChars: 3000,
  duplicateRate: 0.25,
  imageRate: 0.15,
  contextWindow: 200_000,
  pricePerMillion: 3,
  iterations: 5,
};

export interface ScenarioPreset {
  id: string;
  label: string;
  blurb: string;
  config: Partial<BenchConfig>;
}

export const SCENARIO_PRESETS: ScenarioPreset[] = [
  {
    id: "coding",
    label: "Coding session",
    blurb: "60 turns of file reads, edits and test runs.",
    config: { turns: 60, toolChars: 4000, replyChars: 1200, duplicateRate: 0.25, imageRate: 0 },
  },
  {
    id: "debugging",
    label: "Long debugging",
    blurb: "200 rounds chasing one bug, lots of repeated output and logs.",
    config: { turns: 200, toolChars: 6000, replyChars: 900, duplicateRate: 0.55, imageRate: 0.05 },
  },
  {
    id: "computer-use",
    label: "Screenshot-heavy computer use",
    blurb: "80 turns with frequent screenshots polluting the history.",
    config: { turns: 80, toolChars: 2500, replyChars: 800, duplicateRate: 0.2, imageRate: 0.7 },
  },
  {
    id: "short-chat",
    label: "Short chat",
    blurb: "A quick question-and-answer exchange — overhead barely matters.",
    config: { turns: 8, toolChars: 1500, replyChars: 600, duplicateRate: 0, imageRate: 0 },
  },
  {
    id: "max-context",
    label: "Max-context marathon",
    blurb: "400 turns against a 1M-token window to see who survives longest.",
    config: {
      turns: 400,
      toolChars: 8000,
      replyChars: 2000,
      duplicateRate: 0.4,
      imageRate: 0.1,
      contextWindow: 1_000_000,
    },
  },
];

/** Deterministic PRNG so runs are reproducible and comparable. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WORDS =
  "function export const return import from where select table index cache request response handler validate token buffer stream render state effect query mutation component module service client server".split(
    " ",
  );

function fillerText(rand: () => number, chars: number, seedWord: string): string {
  const parts: string[] = [seedWord];
  let length = seedWord.length;
  while (length < chars) {
    const word = WORDS[Math.floor(rand() * WORDS.length)];
    parts.push(word);
    length += word.length + 1;
  }
  return parts.join(" ").slice(0, chars);
}

export interface GeneratedSession {
  history: Message[];
  /** History length (message count) at the end of each simulated turn. */
  snapshotEnds: number[];
  label: string;
}

/** Build a synthetic agent session: user prompt → tool call → tool result →
 *  assistant reply, repeated. Turn boundaries are returned for the growth
 *  simulation. */
export function generateSession(config: BenchConfig, seed = 42): GeneratedSession {
  const rand = mulberry32(seed);
  const history: Message[] = [
    { role: "system", content: "You are a careful coding agent. Use tools to inspect and edit the workspace." },
  ];
  const snapshotEnds: number[] = [];
  let previousToolOutput = "";

  for (let turn = 0; turn < config.turns; turn += 1) {
    const task = `Turn ${turn + 1}: inspect the relevant files, make the change, and run the tests.`;
    history.push({
      role: "user",
      content: task,
      context: turn === 0 ? fillerText(rand, config.contextChars, "project context:") : undefined,
    });

    const callId = `call-${turn}`;
    history.push({
      role: "assistant",
      content: `Working on turn ${turn + 1} — reading files and running checks.`,
      toolCalls: [
        {
          id: callId,
          name: turn % 3 === 0 ? "run_command" : "read_file",
          arguments: { path: `src/module-${turn % 12}.ts` },
        },
      ],
    });

    const isDuplicate = previousToolOutput.length > 0 && rand() < config.duplicateRate;
    const toolOutput = isDuplicate
      ? previousToolOutput
      : fillerText(rand, config.toolChars, `tool output for turn ${turn + 1}:`);
    previousToolOutput = toolOutput;
    history.push({
      role: "tool",
      content: toolOutput,
      toolCallId: callId,
      toolName: turn % 3 === 0 ? "run_command" : "read_file",
      images: rand() < config.imageRate ? ["data:image/png;base64,screenshot"] : undefined,
    });

    history.push({
      role: "assistant",
      content: fillerText(rand, config.replyChars, `Turn ${turn + 1} result:`),
    });
    snapshotEnds.push(history.length);
  }

  return { history, snapshotEnds, label: `${config.turns} synthetic turns` };
}

/** Validate/normalize a pasted JSON history. Throws with a readable message. */
export function parseCustomHistory(json: string): GeneratedSession {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error("That is not valid JSON. Paste an array of messages like [{ \"role\": \"user\", \"content\": \"…\" }].");
  }
  if (!Array.isArray(parsed)) {
    throw new Error("Expected a JSON array of messages.");
  }
  const roles = new Set(["user", "assistant", "system", "tool"]);
  const history: Message[] = [];
  for (const [index, entry] of parsed.entries()) {
    if (typeof entry !== "object" || entry === null) {
      throw new Error(`Message ${index + 1} is not an object.`);
    }
    const candidate = entry as Record<string, unknown>;
    const role = typeof candidate.role === "string" && roles.has(candidate.role) ? candidate.role : "user";
    history.push({
      role: role as Message["role"],
      content: typeof candidate.content === "string" ? candidate.content : "",
      context: typeof candidate.context === "string" ? candidate.context : undefined,
      toolName: typeof candidate.toolName === "string" ? candidate.toolName : undefined,
      images: Array.isArray(candidate.images) ? candidate.images.filter((i): i is string => typeof i === "string") : undefined,
    });
  }
  if (history.length === 0) throw new Error("The history is empty.");
  // Growth snapshots every 10 messages — good enough for a pasted history.
  const snapshotEnds: number[] = [];
  for (let end = 10; end < history.length; end += 10) snapshotEnds.push(end);
  snapshotEnds.push(history.length);
  return { history, snapshotEnds, label: `Custom history (${history.length} messages)` };
}

/* ── Strategies ─────────────────────────────────────────────────────── */

export type StrategyKind = "struct" | "baseline";

export interface Strategy {
  id: string;
  label: string;
  kind: StrategyKind;
  description: string;
  apply: (history: Message[], contextWindow: number) => Message[];
}

/** Naive agent loop: resend everything, every round. */
const fullResend: Strategy = {
  id: "raw",
  label: "Full resend (baseline)",
  kind: "baseline",
  description: "No trimming at all — the whole conversation is resent each round.",
  apply: (history) => history,
};

/** Naive sliding window: keep system + first request + last 20 messages. */
const lastWindow: Strategy = {
  id: "window",
  label: "Last-20 window (baseline)",
  kind: "baseline",
  description: "Keeps the system prompt, first request and the newest 20 messages; can split tool call/result pairs.",
  apply: (history) => {
    if (history.length <= 22) return history;
    const head: Message[] = [];
    let index = 0;
    while (index < history.length && history[index].role === "system") {
      head.push(history[index]);
      index += 1;
    }
    if (index < history.length && history[index].role === "user") head.push(history[index]);
    return [...head, ...history.slice(-20)];
  },
};

/** Simple cap: every tool result is clipped to 2000 chars, nothing else. */
const truncateTools: Strategy = {
  id: "truncate",
  label: "Cap tool output (baseline)",
  kind: "baseline",
  description: "Every tool result clipped to 2000 chars. Images, prose and duplicates untouched.",
  apply: (history) =>
    history.map((message) =>
      message.role === "tool" && message.content.length > 2000
        ? { ...message, content: `${message.content.slice(0, 2000)}\n… (truncated)` }
        : message,
    ),
};

/** Struct, conservation only (what App.tsx does before compaction runs). */
const structConserve: Strategy = {
  id: "struct-conserve",
  label: "Struct — conserve only",
  kind: "struct",
  description: "Struct's real conserveAgentHistory(): tiered tool-output trims, duplicate stubbing, old screenshots dropped.",
  apply: (history) => conserveAgentHistory(history),
};

/** Struct, compaction only. */
const structCompact: Strategy = {
  id: "struct-compact",
  label: "Struct — compact only",
  kind: "struct",
  description: "Struct's real compactHistory(): drops the oldest middle once the window fills, leaving a digest marker.",
  apply: (history, contextWindow) => compactHistory(history, contextWindow).history,
};

/** Struct as shipped: conserve, then compact (same order as App.tsx). */
const structFull: Strategy = {
  id: "struct-full",
  label: "Struct — conserve + compact",
  kind: "struct",
  description: "The shipped pipeline, in App.tsx order: conserveAgentHistory() then compactHistory().",
  apply: (history, contextWindow) => compactHistory(conserveAgentHistory(history), contextWindow).history,
};

export const BENCH_STRATEGIES: Strategy[] = [
  fullResend,
  lastWindow,
  truncateTools,
  structConserve,
  structCompact,
  structFull,
];

/* ── Measurement ────────────────────────────────────────────────────── */

export interface StrategyResult {
  id: string;
  label: string;
  kind: StrategyKind;
  description: string;
  finalTokens: number;
  finalMessages: number;
  reductionPct: number; // vs full resend, final turn
  windowUsePct: number; // final resend as % of the context window (can exceed 100)
  cumulativeTokens: number; // summed over every simulated round
  cumulativeSavingPct: number; // vs full resend, cumulative
  estimatedCost: number; // USD for the whole session at the chosen price
  avgMsPerRun: number; // transform time on the final history
  overflowSnapshot: number | null; // first round index whose resend exceeds the window
  perSnapshotTokens: number[];
  /** Running billed-token total at each sampled round (weighted when sampled). */
  cumulativeSeries: number[];
}

/** Cap on simulated rounds. Longer sessions are sampled (see below) so the
 *  GUI stays responsive instead of replaying hundreds of rounds per tweak. */
export const MAX_SIM_SNAPSHOTS = 120;

export function runBenchmark(
  session: GeneratedSession,
  config: BenchConfig,
): { rawFinalTokens: number; sampledEvery: number; results: StrategyResult[] } {
  const { history, snapshotEnds } = session;
  const rawFinalTokens = estimateHistoryTokens(history);
  const iterations = Math.max(1, Math.round(config.iterations));

  // Sample long sessions: replay every Nth round and weight it by N when
  // totalling the cumulative tokens. Exact (stride 1) for sessions up to
  // MAX_SIM_SNAPSHOTS rounds; an estimate beyond that.
  const sampledEvery =
    snapshotEnds.length > MAX_SIM_SNAPSHOTS
      ? Math.ceil(snapshotEnds.length / MAX_SIM_SNAPSHOTS)
      : 1;
  const sampledIndices: number[] = [];
  for (let i = sampledEvery - 1; i < snapshotEnds.length; i += sampledEvery) {
    sampledIndices.push(i);
  }
  if (sampledIndices[sampledIndices.length - 1] !== snapshotEnds.length - 1) {
    sampledIndices.push(snapshotEnds.length - 1);
  }
  const sampledEnds = sampledIndices.map((i) => snapshotEnds[i]);
  // Rounds each sampled point stands for (last point may cover a shorter tail).
  const sampledWeights = sampledIndices.map((snapshotIndex, position) => {
    const previous = position === 0 ? -1 : sampledIndices[position - 1];
    return snapshotIndex - previous;
  });

  const results = BENCH_STRATEGIES.map((strategy): StrategyResult => {
    // Growth simulation: replay the session round by round; each round the
    // provider is billed for the transformed history-so-far.
    const perSnapshotTokens = sampledEnds.map((end) =>
      estimateHistoryTokens(strategy.apply(history.slice(0, end), config.contextWindow)),
    );
    const cumulativeTokens = perSnapshotTokens.reduce(
      (sum, tokens, i) => sum + tokens * sampledWeights[i],
      0,
    );
    const cumulativeSeries: number[] = [];
    perSnapshotTokens.forEach((tokens, i) => {
      const previous = cumulativeSeries[cumulativeSeries.length - 1] ?? 0;
      cumulativeSeries.push(previous + tokens * sampledWeights[i]);
    });

    // Timing: repeat the transform on the final history.
    const startedAt = performance.now();
    for (let i = 0; i < iterations; i += 1) {
      strategy.apply(history, config.contextWindow);
    }
    const avgMsPerRun = (performance.now() - startedAt) / iterations;

    const finalTokens = perSnapshotTokens[perSnapshotTokens.length - 1] ?? rawFinalTokens;
    const overflowSampledIndex = perSnapshotTokens.findIndex(
      (tokens) => tokens > config.contextWindow,
    );
    const overflowIndex =
      overflowSampledIndex >= 0 ? sampledIndices[overflowSampledIndex] : -1;

    return {
      id: strategy.id,
      label: strategy.label,
      kind: strategy.kind,
      description: strategy.description,
      finalTokens,
      finalMessages: strategy.apply(history, config.contextWindow).length,
      reductionPct: rawFinalTokens > 0 ? (1 - finalTokens / rawFinalTokens) * 100 : 0,
      windowUsePct: config.contextWindow > 0 ? (finalTokens / config.contextWindow) * 100 : 0,
      cumulativeTokens,
      cumulativeSavingPct: 0, // filled in below, needs the raw total
      estimatedCost: (cumulativeTokens / 1_000_000) * config.pricePerMillion,
      avgMsPerRun,
      overflowSnapshot: overflowIndex >= 0 ? overflowIndex + 1 : null,
      perSnapshotTokens,
      cumulativeSeries,
    };
  });

  const rawResult = results.find((r) => r.id === "raw");
  const rawCumulativeTokens = rawResult?.cumulativeTokens ?? 0;
  for (const result of results) {
    result.cumulativeSavingPct =
      rawCumulativeTokens > 0 ? (1 - result.cumulativeTokens / rawCumulativeTokens) * 100 : 0;
  }

  return { rawFinalTokens, sampledEvery, results };
}

export function formatTokens(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(2)}M`;
  if (tokens >= 10_000) return `${(tokens / 1_000).toFixed(1)}k`;
  return `${Math.round(tokens)}`;
}

export function formatCost(usd: number): string {
  if (usd >= 100) return `$${usd.toFixed(2)}`;
  if (usd >= 1) return `$${usd.toFixed(2)}`;
  if (usd >= 0.01) return `$${usd.toFixed(3)}`;
  return `$${usd.toFixed(4)}`;
}
