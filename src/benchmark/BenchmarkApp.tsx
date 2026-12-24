import { memo, useEffect, useMemo, useState, type CSSProperties } from "react";
import {
  DEFAULT_BENCH_CONFIG,
  SCENARIO_PRESETS,
  formatCost,
  formatTokens,
  generateSession,
  parseCustomHistory,
  runBenchmark,
  type BenchConfig,
  type GeneratedSession,
  type StrategyResult,
} from "./benchmarkEngine";

const STRATEGY_COLORS: Record<string, string> = {
  raw: "#f87171",
  window: "#fb923c",
  truncate: "#facc15",
  "struct-conserve": "#60a5fa",
  "struct-compact": "#a78bfa",
  "struct-full": "#34d399",
};

/**
 *
 * <input type="range"> underneath, so keyboard arrows, Home/End and screen
 * readers keep working exactly as with the native control.
 */
const SLIDER_CSS = `
  .bench-slider {
    -webkit-appearance: none;
    appearance: none;
    width: 100%;
    height: 22px;
    background: transparent;
    cursor: pointer;
    --bench-fill: 50%;
  }
  .bench-slider::-webkit-slider-runnable-track {
    height: 6px;
    border-radius: 999px;
    background: var(--fill-2);
  }
  .bench-slider::-webkit-slider-thumb {
    -webkit-appearance: none;
    appearance: none;
    width: 14px;
    height: 20px;
    margin-top: -7px;
    border-radius: 4px;
    background: #ffffff;
    border: 2px solid #000000;
    transition: transform 0.15s ease;
  }
  .bench-slider:hover::-webkit-slider-thumb,
  .bench-slider:focus-visible::-webkit-slider-thumb {
    transform: scale(1.12);
  }
  .bench-slider:active::-webkit-slider-thumb {
    transform: scale(1.2);
    cursor: grabbing;
  }
  .bench-slider::-moz-range-track {
    height: 6px;
    border-radius: 999px;
    background: var(--fill-2);
  }
  .bench-slider::-moz-range-progress {
    height: 6px;
    border-radius: 999px;
    background: #ffffff;
  }
  .bench-slider::-moz-range-thumb {
    width: 10px;
    height: 16px;
    border-radius: 4px;
    background: #ffffff;
    border: 2px solid #000000;
    transition: transform 0.15s ease;
  }
  .bench-slider:hover::-moz-range-thumb,
  .bench-slider:focus-visible::-moz-range-thumb {
    transform: scale(1.12);
  }
  .bench-slider:active::-moz-range-thumb {
    transform: scale(1.2);
    cursor: grabbing;
  }
  .bench-slider:focus {
    outline: none;
  }
  .bench-slider:focus-visible {
    outline: 2px solid #ffffff;
    outline-offset: 2px;
    border-radius: 4px;
  }
`;

function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  hint,
  format,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  hint?: string;
  format?: (n: number) => string;
  onChange: (n: number) => void;
}) {
  const pct = max > min ? Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100)) : 0;
  const display = format ?? ((n: number) => `${n}`);
  return (
    <label className="block">
      <span className="mb-1 flex items-center justify-between gap-2">
        <span className="text-[12px] font-medium text-[var(--text-secondary)]">{label}</span>
        <span className="rounded-md bg-white px-2 py-0.5 font-mono text-[11.5px] font-semibold text-black">
          {display(value)}
        </span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        onChange={(event) => onChange(Number(event.target.value))}
        className="bench-slider"
        style={{ "--bench-fill": `${pct}%` } as CSSProperties}
      />
      <span className="mt-0.5 flex items-center justify-between font-mono text-[10px] leading-none text-[var(--text-faint)]">
        <span>{display(min)}</span>
        <span>{display(max)}</span>
      </span>
      {hint && <span className="mt-1 block text-[11px] leading-snug text-[var(--text-faint)]">{hint}</span>}
    </label>
  );
}

function GrowthChart({
  results,
  getSeries,
  contextWindow,
  ariaLabel,
}: {
  results: StrategyResult[];
  getSeries: (r: StrategyResult) => number[];
  contextWindow?: number;
  ariaLabel: string;
}) {
  const width = 760;
  const height = 260;
  const pad = { left: 56, right: 12, top: 12, bottom: 28 };
  const snapshots = results[0] ? getSeries(results[0]).length : 0;
  const maxTokens = Math.max(
    contextWindow ?? 0,
    ...results.flatMap((r) => getSeries(r)),
    1,
  );
  const x = (index: number) =>
    snapshots <= 1 ? pad.left + 4 : pad.left + ((width - pad.left - pad.right) * index) / (snapshots - 1);
  const y = (tokens: number) =>
    pad.top + ((height - pad.top - pad.bottom) * (1 - tokens / maxTokens));
  const windowY = y(contextWindow ?? maxTokens);

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full" role="img" aria-label={ariaLabel}>
      {[0, 0.25, 0.5, 0.75, 1].map((fraction) => {
        const tokens = maxTokens * fraction;
        const gridY = y(tokens);
        return (
          <g key={fraction}>
            <line x1={pad.left} x2={width - pad.right} y1={gridY} y2={gridY} stroke="var(--border)" strokeWidth="1" />
            <text x={pad.left - 8} y={gridY + 4} textAnchor="end" fontSize="11" fill="var(--text-faint)">
              {formatTokens(tokens)}
            </text>
          </g>
        );
      })}
      {contextWindow !== undefined && (
        <>
          <line x1={pad.left} x2={width - pad.right} y1={windowY} y2={windowY} stroke="#f87171" strokeWidth="1.5" strokeDasharray="6 4" />
          <text x={width - pad.right} y={windowY - 6} textAnchor="end" fontSize="11" fill="#f87171">
            context window ({formatTokens(contextWindow)})
          </text>
        </>
      )}
      {results.map((result) => (
        <polyline
          key={result.id}
          fill="none"
          stroke={STRATEGY_COLORS[result.id] ?? "#a1a1a1"}
          strokeWidth={result.id === "struct-full" ? 2.5 : 1.6}
          points={getSeries(result).map((tokens, i) => `${x(i)},${y(tokens)}`).join(" ")}
        />
      ))}
      <text x={pad.left} y={height - 6} fontSize="11" fill="var(--text-faint)">
        round 1
      </text>
      <text x={width - pad.right} y={height - 6} textAnchor="end" fontSize="11" fill="var(--text-faint)">
        round {snapshots}
      </text>
    </svg>
  );
}

function CumulativeBars({ results }: { results: StrategyResult[] }) {
  const sorted = [...results].sort((a, b) => a.cumulativeTokens - b.cumulativeTokens);
  const max = Math.max(...sorted.map((r) => r.cumulativeTokens), 1);
  return (
    <div className="flex flex-col gap-2">
      {sorted.map((result) => (
        <div key={result.id} className="flex items-center gap-3">
          <span className="w-44 shrink-0 truncate text-[12px] text-[var(--text-secondary)]" title={result.label}>
            {result.label}
          </span>
          <span className="h-5 flex-1 overflow-hidden rounded bg-[var(--fill-1)]">
            <span
              className="block h-full rounded"
              style={{
                width: `${Math.max(1.5, (result.cumulativeTokens / max) * 100)}%`,
                background: STRATEGY_COLORS[result.id] ?? "#a1a1a1",
              }}
            />
          </span>
          <span className="w-36 shrink-0 text-right font-mono text-[12px] text-[var(--text-primary)]">
            {formatTokens(result.cumulativeTokens)} tok · {formatCost(result.estimatedCost)}
          </span>
        </div>
      ))}
    </div>
  );
}

const perRoundSeries = (r: StrategyResult) => r.perSnapshotTokens;
const cumulativeSeriesOf = (r: StrategyResult) => r.cumulativeSeries;

/** Horizontal bars, one per strategy, ascending by value. */
function StrategyBars({
  results,
  getValue,
  formatValue,
  maxValue,
}: {
  results: StrategyResult[];
  getValue: (r: StrategyResult) => number;
  formatValue: (r: StrategyResult) => string;
  maxValue?: number;
}) {
  const sorted = [...results].sort((a, b) => getValue(a) - getValue(b));
  const max = Math.max(maxValue ?? 0, ...sorted.map((r) => getValue(r)), 1);
  return (
    <div className="flex flex-col gap-2">
      {sorted.map((result) => (
        <div key={result.id} className="flex items-center gap-3">
          <span className="w-44 shrink-0 truncate text-[12px] text-[var(--text-secondary)]" title={result.label}>
            {result.label}
          </span>
          <span className="h-5 flex-1 overflow-hidden rounded bg-white/5">
            <span
              className="block h-full rounded"
              style={{
                width: `${Math.max(1.5, (getValue(result) / max) * 100)}%`,
                background: STRATEGY_COLORS[result.id] ?? "#a1a1a1",
              }}
            />
          </span>
          <span className="w-32 shrink-0 text-right font-mono text-[12px] tabular-nums text-[var(--text-primary)]">
            {formatValue(result)}
          </span>
        </div>
      ))}
    </div>
  );
}

const finalTokensOf = (r: StrategyResult) => r.finalTokens;
const cumulativeCostOf = (r: StrategyResult) => r.estimatedCost;
const windowUseOf = (r: StrategyResult) => r.windowUsePct;
const runMsOf = (r: StrategyResult) => r.avgMsPerRun;
const fmtFinal = (r: StrategyResult) => `${formatTokens(r.finalTokens)} tok`;
const fmtCost = (r: StrategyResult) => formatCost(r.estimatedCost);
const fmtWindowUse = (r: StrategyResult) => `${r.windowUsePct.toFixed(1)}%`;
const fmtMs = (r: StrategyResult) => `${r.avgMsPerRun.toFixed(2)} ms`;

const MemoGrowthChart = memo(GrowthChart);
const MemoCumulativeBars = memo(CumulativeBars);
const MemoStrategyBars = memo(StrategyBars);

function ResultsTable({ results, rounds }: { results: StrategyResult[]; rounds: number }) {
  const raw = results.find((r) => r.id === "raw");
  return (
    <section className="overflow-x-auto rounded-2xl bg-[var(--bg-panel)] shadow-sm ring-1 ring-white/5">
      <table className="w-full min-w-[980px] text-left text-[12px]">
        <thead>
          <tr className="border-b border-white/10 text-[10.5px] uppercase tracking-wider text-[var(--text-faint)]">
            <th className="px-4 py-3 font-semibold">Strategy</th>
            <th className="px-4 py-3 text-right font-semibold">Final tokens</th>
            <th className="px-4 py-3 text-right font-semibold">Saved final</th>
            <th className="px-4 py-3 text-right font-semibold">Window used</th>
            <th className="px-4 py-3 text-right font-semibold">Cumulative</th>
            <th className="px-4 py-3 text-right font-semibold">Saved cum.</th>
            <th className="px-4 py-3 text-right font-semibold">Est. cost</th>
            <th className="px-4 py-3 text-right font-semibold">Cost saved (cum.)</th>
            <th className="px-4 py-3 text-right font-semibold">ms / run</th>
            <th className="px-4 py-3 text-right font-semibold">Window overflow</th>
          </tr>
        </thead>
        <tbody>
          {[...results]
            .sort((a, b) => a.cumulativeTokens - b.cumulativeTokens)
            .map((result) => (
              <tr
                key={result.id}
                className="border-b border-white/5 transition-colors last:border-0 hover:bg-white/[0.03]"
                title={result.description}
              >
                <td className="px-4 py-3">
                  <span className="flex items-center gap-2 font-medium text-[var(--text-primary)]">
                    <span className="inline-block h-1.5 w-4 shrink-0 rounded-sm" style={{ background: STRATEGY_COLORS[result.id] }} />
                    {result.label}
                    <span
                      className={`px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wider ${
                        result.kind === "struct" ? "bg-white text-black" : "bg-white/10 text-white/80"
                      }`}
                    >
                      {result.kind === "struct" ? "Struct" : "Baseline"}
                    </span>
                  </span>
                  <span className="mt-1 block max-w-md text-[11px] font-normal leading-snug text-[var(--text-muted)]">
                    {result.description}
                  </span>
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums">{formatTokens(result.finalTokens)}</td>
                <td className="px-4 py-3 text-right font-mono tabular-nums">
                  {formatTokens(Math.max(0, (raw?.finalTokens ?? 0) - result.finalTokens))} ({result.reductionPct.toFixed(1)}%)
                </td>
                <td className={`px-4 py-3 text-right font-mono tabular-nums ${result.windowUsePct > 100 ? "font-semibold text-red-400" : ""}`}>
                  {result.windowUsePct.toFixed(1)}%
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums">{formatTokens(result.cumulativeTokens)}</td>
                <td className="px-4 py-3 text-right font-mono tabular-nums">
                  {formatTokens(Math.max(0, (raw?.cumulativeTokens ?? 0) - result.cumulativeTokens))} ({result.cumulativeSavingPct.toFixed(1)}%)
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums">{formatCost(result.estimatedCost)}</td>
                <td className="px-4 py-3 text-right font-mono tabular-nums">{formatCost(Math.max(0, (raw?.estimatedCost ?? 0) - result.estimatedCost))}</td>
                <td className="px-4 py-3 text-right font-mono tabular-nums text-[var(--text-secondary)]">{result.avgMsPerRun.toFixed(2)}</td>
                <td className="px-4 py-3 text-right font-mono tabular-nums">
                  {result.overflowSnapshot ? (
                    <span className="font-semibold text-red-400">round {result.overflowSnapshot}/{rounds}</span>
                  ) : (
                    <span className="font-semibold text-white">never</span>
                  )}
                </td>
              </tr>
            ))}
        </tbody>
      </table>
    </section>
  );
}

const MemoResultsTable = memo(ResultsTable);

function download(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export default function BenchmarkApp() {
  // `config` is the live draft the sliders edit; `committedConfig` is what the
  // (expensive) benchmark actually runs on. Committing is debounced so dragging
  // a slider repaints instantly instead of replaying hundreds of rounds per tick.
  const [config, setConfig] = useState<BenchConfig>(DEFAULT_BENCH_CONFIG);
  const [committedConfig, setCommittedConfig] = useState<BenchConfig>(DEFAULT_BENCH_CONFIG);
  const isComputing = committedConfig !== config;

  useEffect(() => {
    if (committedConfig === config) return;
    const timer = window.setTimeout(() => setCommittedConfig(config), 250);
    return () => window.clearTimeout(timer);
  }, [config, committedConfig]);
  const [presetId, setPresetId] = useState<string | null>("coding");
  const [customJson, setCustomJson] = useState("");
  const [customSession, setCustomSession] = useState<GeneratedSession | null>(null);
  const [customError, setCustomError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const patch = (next: Partial<BenchConfig>) => {
    setConfig((prev) => ({ ...prev, ...next }));
    setCustomSession(null);
    setPresetId(null);
  };

  const session = useMemo<GeneratedSession>(
    () => customSession ?? generateSession(committedConfig),
    [committedConfig, customSession],
  );
  const { rawFinalTokens, sampledEvery, results } = useMemo(
    () => runBenchmark(session, committedConfig),
    [session, committedConfig],
  );

  const structFull = results.find((r) => r.id === "struct-full");
  const raw = results.find((r) => r.id === "raw");
  const rounds = session.snapshotEnds.length;

  const applyPreset = (id: string) => {
    const preset = SCENARIO_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    setConfig({ ...DEFAULT_BENCH_CONFIG, ...preset.config });
    setPresetId(id);
    setCustomSession(null);
    setCustomError(null);
  };

  const loadCustom = () => {
    try {
      setCustomSession(parseCustomHistory(customJson));
      setCustomError(null);
      setPresetId(null);
    } catch (error) {
      setCustomError(error instanceof Error ? error.message : String(error));
    }
  };

  const summaryText = [
    `Struct benchmark — ${session.label}`,
    `Context window: ${formatTokens(committedConfig.contextWindow)} tokens · price $${committedConfig.pricePerMillion}/1M input tokens`,
    "",
    ...[...results]
      .sort((a, b) => a.cumulativeTokens - b.cumulativeTokens)
      .map(
        (r) =>
          `${r.label}: final ${formatTokens(r.finalTokens)} tok (${r.reductionPct.toFixed(1)}% vs full resend), ` +
          `cumulative ${formatTokens(r.cumulativeTokens)} tok (${r.cumulativeSavingPct.toFixed(1)}% saved), ` +
          `est. ${formatCost(r.estimatedCost)}, ${r.avgMsPerRun.toFixed(2)} ms/run` +
          (r.overflowSnapshot ? `, overflows window at round ${r.overflowSnapshot}` : ""),
      ),
  ].join("\n");

  const exportCsv = () => {
    const rows = [
      "strategy,kind,final_tokens,reduction_pct,window_use_pct,cumulative_tokens,cumulative_saving_pct,estimated_cost_usd,ms_per_run,overflow_round",
      ...results.map((r) =>
        [
          `"${r.label}"`,
          r.kind,
          r.finalTokens,
          r.reductionPct.toFixed(2),
          r.windowUsePct.toFixed(2),
          r.cumulativeTokens,
          r.cumulativeSavingPct.toFixed(2),
          r.estimatedCost.toFixed(6),
          r.avgMsPerRun.toFixed(3),
          r.overflowSnapshot ?? "",
        ].join(","),
      ),
    ].join("\n");
    download("struct-benchmark.csv", rows, "text/csv");
  };

  return (
    <div className="min-h-screen bg-[var(--bg-base)] text-[var(--text-primary)]">
      <style>{SLIDER_CSS}</style>
      <header className="sticky top-0 z-10 border-b border-white/10 bg-[var(--bg-base)]/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-3 px-6 py-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-[17px] font-semibold tracking-tight">Benchmarks for Struct</h1>
              <span className="text-[11px] font-medium text-[var(--text-muted)]" role="status">
                {isComputing ? "Updating…" : "Up to date"}
              </span>
            </div>
            <p className="mt-1 max-w-2xl text-[12.5px] leading-relaxed text-[var(--text-muted)]">
              Replays a session through Struct's real history pipeline and compares token usage,
              cumulative cost and transform speed against simple baseline strategies. Baselines are
              emulations of naive agent behaviour.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() =>
                void navigator.clipboard?.writeText(summaryText).then(() => {
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 2000);
                })
              }
              className="flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-[12px] font-medium ring-1 ring-white/10 transition hover:bg-white/15"
            >
              {copied ? "Copied" : "Copy summary"}
            </button>
            <button
              type="button"
              onClick={exportCsv}
              className="flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-[12px] font-medium ring-1 ring-white/10 transition hover:bg-white/15"
            >
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => download("struct-benchmark.json", JSON.stringify({ config: committedConfig, sampledEvery, sessionLabel: session.label, rawFinalTokens, results }, null, 2), "application/json")}
              className="flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-[12px] font-medium ring-1 ring-white/10 transition hover:bg-white/15"
            >
              Export JSON
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto grid max-w-6xl grid-cols-1 items-start gap-6 px-6 py-6 lg:grid-cols-[300px_1fr]">
        <aside className="flex flex-col gap-4 lg:sticky lg:top-[104px]">
          <section>
            <h2 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-widest text-[var(--text-faint)]">
              Scenario
            </h2>
            <div className="flex flex-col gap-1.5">
              {SCENARIO_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset.id)}
                  className={`rounded-xl px-3 py-2.5 text-left transition ${
                    presetId === preset.id && !customSession
                      ? " bg-white/15 ring-1 ring-white"
                      : " bg-[var(--bg-panel)] ring-1 ring-white/5 hover:bg-white/[0.06]"
                  }`}
                >
                  <span className="block text-[13px] font-medium">{preset.label}</span>
                  <span className="mt-0.5 block text-[11px] leading-snug text-[var(--text-muted)]">{preset.blurb}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="flex flex-col gap-4 rounded-2xl bg-[var(--bg-panel)] p-4 shadow-sm ring-1 ring-white/5">
            <h2 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-widest text-[var(--text-faint)]">
              Session shape
            </h2>
            <Slider label="Turns" value={config.turns} min={1} max={400} onChange={(n) => patch({ turns: n })} />
            <Slider
              label="Tool output size"
              value={config.toolChars}
              min={200}
              max={20000}
              step={200}
              format={(n) => `${n.toLocaleString()} chars`}
              onChange={(n) => patch({ toolChars: n })}
            />
            <Slider
              label="Assistant reply size"
              value={config.replyChars}
              min={100}
              max={6000}
              step={100}
              format={(n) => `${n.toLocaleString()} chars`}
              onChange={(n) => patch({ replyChars: n })}
            />
            <Slider
              label="Duplicate tool output"
              value={Math.round(config.duplicateRate * 100)}
              min={0}
              max={90}
              format={(n) => `${n}% of rounds`}
              hint="Chance a round repeats the previous tool result verbatim."
              onChange={(n) => patch({ duplicateRate: n / 100 })}
            />
            <Slider
              label="Screenshots"
              value={Math.round(config.imageRate * 100)}
              min={0}
              max={100}
              format={(n) => `${n}% of rounds`}
              hint="Each kept image costs ~1200 tokens every round it is resent."
              onChange={(n) => patch({ imageRate: n / 100 })}
            />
          </section>

          <section className="flex flex-col gap-4 rounded-2xl bg-[var(--bg-panel)] p-4 shadow-sm ring-1 ring-white/5">
            <h2 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-widest text-[var(--text-faint)]">
              Model &amp; pricing
            </h2>
            <label className="block">
              <span className="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">Context window</span>
              <select
                value={config.contextWindow}
                onChange={(event) => patch({ contextWindow: Number(event.target.value) })}
                className="w-full rounded-lg  bg-[var(--bg-input)] px-2 py-1.5 text-[13px]"
              >
                {[8_000, 32_000, 128_000, 200_000, 400_000, 1_000_000].map((size) => (
                  <option key={size} value={size}>
                    {size.toLocaleString()} tokens
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">
                Input price (USD per 1M tokens)
              </span>
              <input
                type="number"
                min={0}
                step={0.1}
                value={config.pricePerMillion}
                onChange={(event) => patch({ pricePerMillion: Math.max(0, Number(event.target.value) || 0) })}
                className="w-full rounded-lg bg-[var(--bg-input)] px-2 py-1.5 font-mono text-[13px]"
              />
              <span className="mt-1 block text-[11px] text-[var(--text-faint)]">
                Examples: $0.15 budget models · $1 mid-tier · $3–$5 frontier. Edit to match your provider.
              </span>
            </label>
            <Slider
              label="Timing repetitions"
              value={config.iterations}
              min={1}
              max={100}
              hint="How many times each transform runs on the final history for the ms/run figure."
              onChange={(n) => patch({ iterations: n })}
            />
          </section>

          <section className="rounded-2xl bg-[var(--bg-panel)] p-4 shadow-sm ring-1 ring-white/5">
            <h2 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-widest text-[var(--text-faint)]">
              Custom history
            </h2>
            <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-muted)]">
              Paste a JSON array of messages (<code className="font-mono">role</code> /{" "}
              <code className="font-mono">content</code>, optional <code className="font-mono">context</code>,{" "}
              <code className="font-mono">toolName</code>, <code className="font-mono">images</code>) exported from
              any chat. Session-shape sliders are ignored while a custom history is loaded.
            </p>
            <textarea
              value={customJson}
              onChange={(event) => setCustomJson(event.target.value)}
              rows={5}
              placeholder='[{"role":"user","content":"fix the build"}, …]'
              className="mt-2 w-full resize-y rounded-lg bg-[var(--bg-input)] px-2 py-1.5 font-mono text-[11px]"
            />
            {customError && <p className="mt-1 text-[11px] text-red-400">{customError}</p>}
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                onClick={loadCustom}
                className="rounded-lg bg-white px-3 py-1.5 text-[12px] font-semibold text-black transition hover:bg-white/85"
              >
                Load history
              </button>
              {customSession && (
                <button
                  type="button"
                  onClick={() => {
                    setCustomSession(null);
                    setCustomJson("");
                  }}
                  className="rounded-lg border border-[var(--border-strong)] px-3 py-1.5 text-[12px] font-medium transition hover:bg-[var(--fill-2)]"
                >
                  Back to synthetic
                </button>
              )}
            </div>
          </section>
        </aside>

        <main className="flex min-w-0 flex-col gap-5">
          {structFull && raw && (
            <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[
                { label: "Final resend — Struct", value: `${formatTokens(structFull.finalTokens)} tok`, sub: `${structFull.reductionPct.toFixed(1)}% less than full resend` },
                { label: "Final resend — baseline", value: `${formatTokens(raw.finalTokens)} tok`, sub: `${raw.finalMessages} messages resent` },
                { label: "Cumulative saving", value: `${structFull.cumulativeSavingPct.toFixed(1)}%`, sub: `${formatTokens(raw.cumulativeTokens - structFull.cumulativeTokens)} tokens over ${rounds} rounds` },
                { label: "Session cost at this price", value: formatCost(structFull.estimatedCost), sub: `vs ${formatCost(raw.estimatedCost)} full resend` },
              ].map((stat) => (
                <div key={stat.label} className="rounded-2xl bg-[var(--bg-panel)] px-4 py-3.5 shadow-sm ring-1 ring-white/5">
                  <p className="text-[10.5px] font-semibold uppercase tracking-widest text-[var(--text-faint)]">
                    {stat.label}
                  </p>
                  <p className="mt-1.5 text-[19px] font-semibold leading-none tracking-tight tabular-nums">{stat.value}</p>
                  <p className="mt-1.5 text-[11px] leading-snug text-[var(--text-muted)]">{stat.sub}</p>
                </div>
              ))}
            </section>
          )}

          <section className={`rounded-2xl bg-[var(--bg-panel)] p-5 shadow-sm ring-1 ring-white/5 transition-opacity ${isComputing ? "opacity-60" : ""}`}>
            <h2 className="flex items-center gap-2 text-[13.5px] font-semibold tracking-tight">
              Tokens resent each round
              <span className="font-normal text-[var(--text-faint)]">— {session.label}</span>
            </h2>
            <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
              Flat lines are strategies holding the resend under control; lines crossing the dashed window would overflow the model.
            </p>
            <div className="mt-3">
              <MemoGrowthChart results={results} getSeries={perRoundSeries} contextWindow={committedConfig.contextWindow} ariaLabel="Tokens resent per round" />
            </div>
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
              {results.map((result) => (
                <span key={result.id} className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                  <span className="inline-block h-1.5 w-4 rounded-sm" style={{ background: STRATEGY_COLORS[result.id] }} />
                  {result.label}
                </span>
              ))}
            </div>
          </section>

          <section className={`rounded-2xl bg-[var(--bg-panel)] p-5 shadow-sm ring-1 ring-white/5 transition-opacity ${isComputing ? "opacity-60" : ""}`}>
            <h2 className="flex items-center gap-2 text-[13.5px] font-semibold tracking-tight">
              Cumulative tokens billed over the session
            </h2>
            <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
              Every round resends the history, so this area — not the final size — is what you pay for.
            </p>
            <div className="mt-4">
              <MemoCumulativeBars results={results} />
            </div>
          </section>

          <section className={`rounded-2xl bg-[var(--bg-panel)] p-5 shadow-sm ring-1 ring-white/5 transition-opacity ${isComputing ? "opacity-60" : ""}`}>
            <h2 className="text-[13.5px] font-semibold tracking-tight">Cumulative tokens billed over time</h2>
            <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
              Running total of every resend. The gap between lines at the right edge is the money saved by the
              most conservative strategies over the whole session.
            </p>
            <div className="mt-3">
              <MemoGrowthChart results={results} getSeries={cumulativeSeriesOf} ariaLabel="Cumulative tokens billed over time" />
            </div>
          </section>

          <div className={`grid grid-cols-1 gap-5 xl:grid-cols-2 transition-opacity ${isComputing ? "opacity-60" : ""}`}>
            <section className="rounded-2xl bg-[var(--bg-panel)] p-5 shadow-sm ring-1 ring-white/5">
              <h2 className="text-[13.5px] font-semibold tracking-tight">Final resend size</h2>
              <p className="mb-4 mt-1 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
                Tokens in the history on the last round only.
              </p>
              <MemoStrategyBars results={results} getValue={finalTokensOf} formatValue={fmtFinal} />
            </section>

            <section className="rounded-2xl bg-[var(--bg-panel)] p-5 shadow-sm ring-1 ring-white/5">
              <h2 className="text-[13.5px] font-semibold tracking-tight">Cumulative cost</h2>
              <p className="mb-4 mt-1 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
                Whole-session input cost at the price above.
              </p>
              <MemoStrategyBars results={results} getValue={cumulativeCostOf} formatValue={fmtCost} />
            </section>

            <section className="rounded-2xl bg-[var(--bg-panel)] p-5 shadow-sm ring-1 ring-white/5">
              <h2 className="text-[13.5px] font-semibold tracking-tight">Context window used at final round</h2>
              <p className="mb-4 mt-1 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
                Final resend as a percentage of the window. Anything over 100% no longer fits the model.
              </p>
              <MemoStrategyBars
                results={results}
                getValue={windowUseOf}
                formatValue={fmtWindowUse}
                maxValue={Math.max(100, ...results.map((r) => r.windowUsePct))}
              />
            </section>

            <section className="rounded-2xl bg-[var(--bg-panel)] p-5 shadow-sm ring-1 ring-white/5">
              <h2 className="text-[13.5px] font-semibold tracking-tight">Transform time</h2>
              <p className="mb-4 mt-1 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
                Wall-clock time of each strategy's transform on the final history, per run.
              </p>
              <MemoStrategyBars results={results} getValue={runMsOf} formatValue={fmtMs} />
            </section>
          </div>

          <div className={isComputing ? "opacity-60 transition-opacity" : ""}>
            <MemoResultsTable results={results} rounds={rounds} />
          </div>


          <p className="text-[11px] leading-relaxed text-[var(--text-faint)]">
            Token counts use the app's own estimator (~4 chars/token, ~1200 tokens per image) — close enough for
            comparing strategies, not a provider-exact count. Timings are transform wall-clock on this machine and
            will vary run to run. Raw final history: {rawFinalTokens.toLocaleString()} tokens ·{" "}
            {session.history.length} messages.
            {sampledEvery > 1 && (
              <>
                {" "}Long session: rounds are simulated every {sampledEvery}th round and weighted back up, so
                cumulative figures are estimates.
              </>
            )}
          </p>
        </main>
      </div>
    </div>
  );
}
