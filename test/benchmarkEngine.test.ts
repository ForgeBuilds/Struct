import { describe, expect, it } from "vitest";
import {
  BENCH_STRATEGIES,
  DEFAULT_BENCH_CONFIG,
  generateSession,
  parseCustomHistory,
  runBenchmark,
} from "../src/benchmark/benchmarkEngine";

describe("benchmarkEngine", () => {
  it("generates a deterministic session with one snapshot per turn", () => {
    const first = generateSession(DEFAULT_BENCH_CONFIG);
    const second = generateSession(DEFAULT_BENCH_CONFIG);
    expect(first.history).toEqual(second.history);
    expect(first.snapshotEnds).toHaveLength(DEFAULT_BENCH_CONFIG.turns);
    expect(first.snapshotEnds[first.snapshotEnds.length - 1]).toBe(first.history.length);
  });

  it("Struct's full pipeline beats full resend on final and cumulative tokens", () => {
    const { results } = runBenchmark(generateSession(DEFAULT_BENCH_CONFIG), DEFAULT_BENCH_CONFIG);
    const byId = new Map(results.map((r) => [r.id, r]));
    const raw = byId.get("raw")!;
    const full = byId.get("struct-full")!;
    expect(full.finalTokens).toBeLessThan(raw.finalTokens);
    expect(full.cumulativeTokens).toBeLessThan(raw.cumulativeTokens);
    expect(full.reductionPct).toBeGreaterThan(0);
    expect(full.cumulativeSavingPct).toBeGreaterThan(0);
    expect(full.estimatedCost).toBeLessThan(raw.estimatedCost);
    expect(full.windowUsePct).toBeLessThan(raw.windowUsePct);
    // Cumulative series ends at the cumulative total and never decreases.
    expect(full.cumulativeSeries).toHaveLength(full.perSnapshotTokens.length);
    expect(full.cumulativeSeries[full.cumulativeSeries.length - 1]).toBe(full.cumulativeTokens);
    for (let i = 1; i < full.cumulativeSeries.length; i += 1) {
      expect(full.cumulativeSeries[i]).toBeGreaterThanOrEqual(full.cumulativeSeries[i - 1]);
    }
  });

  it("conserve-only never grows the history; full pipeline never adds messages beyond raw", () => {
    const session = generateSession(DEFAULT_BENCH_CONFIG);
    const { results } = runBenchmark(session, DEFAULT_BENCH_CONFIG);
    for (const result of results) {
      expect(result.finalMessages).toBeLessThanOrEqual(session.history.length + 1);
    }
  });

  it("flags window overflow for the raw baseline on a small window", () => {
    const config = { ...DEFAULT_BENCH_CONFIG, turns: 30, contextWindow: 8000 };
    const { results } = runBenchmark(generateSession(config), config);
    const raw = results.find((r) => r.id === "raw")!;
    expect(raw.overflowSnapshot).not.toBeNull();
  });

  it("samples long sessions instead of replaying every round", () => {
    const config = { ...DEFAULT_BENCH_CONFIG, turns: 400 };
    const { sampledEvery, results } = runBenchmark(generateSession(config), config);
    expect(sampledEvery).toBeGreaterThan(1);
    for (const result of results) {
      expect(result.perSnapshotTokens.length).toBeLessThanOrEqual(121);
      // Weighted cumulative must still be in the right ballpark vs. the final per-round cost.
      expect(result.cumulativeTokens).toBeGreaterThan(result.finalTokens);
    }
    const raw = results.find((r) => r.id === "raw")!;
    const full = results.find((r) => r.id === "struct-full")!;
    expect(full.cumulativeTokens).toBeLessThan(raw.cumulativeTokens);
  });

  it("every strategy reports a per-snapshot series matching the turn count", () => {
    const config = { ...DEFAULT_BENCH_CONFIG, turns: 12 };
    const { results } = runBenchmark(generateSession(config), config);
    for (const result of results) {
      expect(result.perSnapshotTokens).toHaveLength(12);
      expect(result.avgMsPerRun).toBeGreaterThanOrEqual(0);
    }
  });

  it("exposes the baseline and Struct strategies", () => {
    const kinds = BENCH_STRATEGIES.map((s) => s.kind);
    expect(kinds.filter((k) => k === "struct")).toHaveLength(3);
    expect(kinds.filter((k) => k === "baseline")).toHaveLength(3);
  });

  it("parses a custom JSON history and rejects garbage", () => {
    const session = parseCustomHistory(
      JSON.stringify([
        { role: "user", content: "fix it", context: "file contents" },
        { role: "tool", content: "output", toolName: "read_file" },
      ]),
    );
    expect(session.history).toHaveLength(2);
    expect(session.snapshotEnds[session.snapshotEnds.length - 1]).toBe(2);
    expect(() => parseCustomHistory("not json")).toThrow();
    expect(() => parseCustomHistory("{}")).toThrow();
    expect(() => parseCustomHistory("[]")).toThrow();
  });
});
