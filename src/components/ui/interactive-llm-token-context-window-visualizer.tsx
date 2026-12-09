/*
 * Interactive LLM Token & Context Window Visualizer
 * Source: 21st.dev — @themeocean
 *   https://21st.dev/@themeocean/components/interactive-llm-token-context-window-visualizer
 * License: MIT
 *
 * Adapted for Struct: `framer-motion` → `motion/react`, lucide icons →
 * react-icons, shadcn semantic tokens → Struct's CSS variables, and the
 * shared `cn` helper inlined (the app has no `@/lib/utils`).
 */

"use client";

import * as React from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { IoCashOutline} from "react-icons/io5";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export interface TokenSegment {
  id: string;
  label: string;
  tokens: number;
  /** Price in dollars for one million tokens of this kind. */
  costPerMillion: number;
  /** Tailwind background class that colours the bar and the legend dot, for example "bg-violet-500". */
  colorClass: string;
}

export interface ComponentProps {
  modelName: string;
  /** Size of the context window. */
  maxTokens: number;
  segments: TokenSegment[];
  /** Small heading above the bar. */
  title?: string;
  className?: string;
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

/** Minimal class-name joiner (no shared `cn` helper in this codebase). */
function cn(...inputs: Array<string | false | null | undefined>) {
  return inputs.filter(Boolean).join(" ");
}

const fmtTokens = (n: number) => Math.round(n).toLocaleString("en-US");

// Tiny amounts keep four decimals, larger ones two
const fmtCost = (n: number) => "$" + (n < 0.1 ? n.toFixed(4) : n.toFixed(2));

const fmtPercent = (n: number) =>
  (n > 0 && n < 0.1 ? "<0.1" : n.toFixed(n < 10 ? 1 : 0)) + "%";

const costOf = (s: TokenSegment) =>
  (Math.max(0, s.tokens) / 1_000_000) * s.costPerMillion;

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export function Component({
  modelName,
  maxTokens,
  segments,
  title = "Context window",
  className,
}: ComponentProps) {
  const reduced = !!useReducedMotion();
  const [activeId, setActiveId] = React.useState<string | null>(null);

  const used = segments.reduce((sum, s) => sum + Math.max(0, s.tokens), 0);
  const totalCost = segments.reduce((sum, s) => sum + costOf(s), 0);
  const free = Math.max(0, maxTokens - used);
  const over = used > maxTokens;

  // If someone goes over the limit the bar still shows everything, scaled to what was used
  const scale = Math.max(maxTokens, used) || 1;
  const utilization = maxTokens > 0 ? (used / maxTokens) * 100 : 0;

  // Where each segment starts and how wide it is, as a percentage of the bar
  const widths = segments.map((s) => (Math.max(0, s.tokens) / scale) * 100);
  const starts = widths.map((_w, i) =>
    widths.slice(0, i).reduce((sum, x) => sum + x, 0),
  );
  const laid = segments.map((s, i) => ({
    segment: s,
    width: widths[i],
    center: starts[i] + widths[i] / 2,
  }));

  const active = laid.find((l) => l.segment.id === activeId);

  const spring = reduced
    ? { duration: 0 }
    : { type: "spring" as const, stiffness: 140, damping: 22 };

  return (
    <section
      className={cn(
        "w-full max-w-2xl rounded-2xl bg-[var(--bg-elevated)] p-5 text-[var(--text-primary)] shadow-sm sm:p-6",
        className,
      )}
    >
      {/* Header: model, utilisation and cost */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-muted)]">
            {title}
          </p>
          <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-(--fill-0) px-2.5 py-1 text-xs font-medium">
            
            <button className = "hover:bg-(--fill-2) rounded-lg px-3 py-1"><span className="truncate">{modelName}</span></button>
          </div>
        </div>

        <div className="flex items-start gap-6 text-right">
          <div>
            <p className="text-xs text-[var(--text-muted)]">Utilization</p>
            <p
              className={cn(
                "mt-1 text-2xl font-semibold tabular-nums leading-none",
                over
                  ? "text-red-500"
                  : utilization > 85
                    ? "text-amber-500"
                    : "text-[var(--text-primary)]",
              )}
            >
              {fmtPercent(utilization)}
            </p>
          </div>
          <div>
            <p className="flex items-center justify-end gap-1 text-xs text-[var(--text-muted)]">
              <IoCashOutline className="size-3" aria-hidden="true" />
              Est. cost
            </p>
            <p className="mt-1 text-2xl font-semibold tabular-nums leading-none">
              {fmtCost(totalCost)}
            </p>
          </div>
        </div>
      </div>

      {/* Totals */}
      <p className="mt-5 text-sm text-[var(--text-muted)]">
        <span className="font-semibold tabular-nums text-[var(--text-primary)]">
          {fmtTokens(used)}
        </span>{" "}
        of <span className="tabular-nums">{fmtTokens(maxTokens)}</span> tokens
        {over && (
          <span className="ml-2 font-medium text-red-500">Over the limit</span>
        )}
      </p>

      {/* Multi-segment bar */}
      <div className="mt-3 rounded-xl bg-(--fill-1) p-1.5">
        <div className="relative">
          <div
            role="group"
            aria-label="Token usage by category"
            className="flex h-9 gap-[3px]"
            onMouseLeave={() => setActiveId(null)}
          >
            {laid.map(({ segment, width }) => {
              const isActive = activeId === segment.id;
              const dimmed = activeId !== null && !isActive;
              return (
                <motion.button
                  key={segment.id}
                  type="button"
                  aria-label={
                    segment.label +
                    ": " +
                    fmtTokens(segment.tokens) +
                    " tokens, " +
                    fmtCost(costOf(segment))
                  }
                  onMouseEnter={() => setActiveId(segment.id)}
                  onFocus={() => setActiveId(segment.id)}
                  onBlur={() => setActiveId(null)}
                  initial={{ width: 0 }}
                  animate={{
                    width: width + "%",
                    scaleY: isActive && !reduced ? 1.14 : 1,
                  }}
                  transition={spring}
                  style={{ minWidth: segment.tokens > 0 ? 6 : 0 }}
                  className={cn(
                    "h-full origin-center rounded-md transition-opacity duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--accent) focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-elevated)]",
                    segment.colorClass,
                    dimmed ? "opacity-30" : "opacity-100",
                  )}
                />
              );
            })}
          </div>

          {/* Floating breakdown above the segment */}
          <AnimatePresence>
            {active && (
              <motion.div
                key="tip"
                aria-hidden="true"
                initial={
                  reduced ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.96 }
                }
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={
                  reduced ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.96 }
                }
                transition={{ duration: reduced ? 0 : 0.14, ease: "easeOut" }}
                // Clamped so the tooltip never sticks out past the card edges
                style={{
                  left:
                    "clamp(100px, " +
                    active.center +
                    "%, calc(100% - 100px))",
                  x: "-50%",
                }}
                className="pointer-events-none absolute bottom-full z-10 mb-3 w-[200px] rounded-xl  bg-[var(--bg-elevated)] p-3 text-xs shadow-xl shadow-black/10 dark:shadow-black/50"
              >
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      "size-2.5 rounded-full",
                      active.segment.colorClass,
                    )}
                  />
                  <span className="font-semibold">{active.segment.label}</span>
                </div>
                <dl className="mt-2 space-y-1 text-[var(--text-muted)]">
                  <div className="flex justify-between gap-3">
                    <dt>Tokens</dt>
                    <dd className="font-medium tabular-nums text-[var(--text-primary)]">
                      {fmtTokens(active.segment.tokens)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt>Of window</dt>
                    <dd className="font-medium tabular-nums text-[var(--text-primary)]">
                      {fmtPercent(
                        maxTokens > 0
                          ? (active.segment.tokens / maxTokens) * 100
                          : 0,
                      )}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt>Cost</dt>
                    <dd className="font-medium tabular-nums text-[var(--text-primary)]">
                      {fmtCost(costOf(active.segment))}
                    </dd>
                  </div>
                </dl>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Legend: also drives the highlight */}
      <ul className="mt-4 grid gap-1 sm:grid-cols-2">
        {segments.map((s) => {
          const isActive = activeId === s.id;
          return (
            <li key={s.id}>
              <button
                type="button"
                onMouseEnter={() => setActiveId(s.id)}
                onMouseLeave={() => setActiveId(null)}
                onFocus={() => setActiveId(s.id)}
                onBlur={() => setActiveId(null)}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--accent)",
                  isActive ? "bg-(--fill-1)" : "hover:bg-(--fill-1)",
                  activeId !== null && !isActive && "opacity-50",
                )}
              >
                <span
                  className={cn("size-2.5 shrink-0 rounded-full", s.colorClass)}
                />
                <span className="min-w-0 flex-1 truncate">{s.label}</span>
                <span className="shrink-0 text-xs tabular-nums text-[var(--text-muted)]">
                  {fmtTokens(s.tokens)}
                </span>
              </button>
            </li>
          );
        })}
        <li className="flex items-center gap-2.5 px-2.5 py-2 text-sm text-[var(--text-muted)]">
          <span className="size-2.5 shrink-0 rounded-full border border-(--border) bg-(--fill-2)" />
          <span className="flex-1">Free</span>
          <span className="text-xs tabular-nums">{fmtTokens(free)}</span>
        </li>
      </ul>
    </section>
  );
}

export default Component;
