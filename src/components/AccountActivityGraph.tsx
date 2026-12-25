/*
 * Author: madhusudhan
 * Check the LICENSE in the GitHub repo (https://github.com/f-ai-labs/Struct) for more information on permissions to use this code.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { getChatActivity, type ChatActivitySummary } from "../lib/chatActivity";
import { Oval } from 'react-loader-spinner'
/**
 * GitHub-style contribution heatmap of days chats were started, read from the
 * synced `chats` table (created_at) for the signed-in account.
 */

const WEEKS = 24;

/** Accent-driven scale so the graph follows the user's theme. */
const LEVEL_COLORS = [
  "var(--fill-2)",
  "color-mix(in srgb, var(--accent) 22%, transparent)",
  "color-mix(in srgb, var(--accent) 45%, transparent)",
  "color-mix(in srgb, var(--accent) 68%, transparent)",
  "var(--accent)",
];

function dateKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function formatDayLabel(key: string): string {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

interface Cell {
  key: string;
  chats: number;
  level: number;
  future: boolean;
  label: string;
}

export default function AccountActivityGraph({ userId }: { userId: string | null }) {
  const [summary, setSummary] = useState<ChatActivitySummary | null>(null);
  const fetchedForRef = useRef<string | null>(null);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (!userId || fetchedForRef.current === userId) return;
    fetchedForRef.current = userId;
    let cancelled = false;
    void getChatActivity(userId, WEEKS).then((next) => {
      if (!cancelled) setSummary(next);
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const { cells, maxDaily } = useMemo(() => {
    const byDate = new Map((summary?.days ?? []).map((day) => [day.date, day.chats]));
    const max = Math.max(0, ...byDate.values());

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    // Sunday of the first displayed week.
    const start = new Date(today);
    start.setDate(start.getDate() - ((WEEKS - 1) * 7 + start.getDay()));

    const built: Cell[][] = [];
    for (let week = 0; week < WEEKS; week += 1) {
      const column: Cell[] = [];
      for (let weekday = 0; weekday < 7; weekday += 1) {
        const date = new Date(start);
        date.setDate(start.getDate() + week * 7 + weekday);
        const key = dateKey(date);
        const chats = byDate.get(key) ?? 0;
        const future = date > today;
        const level =
          future || chats === 0 || max === 0
            ? 0
            : chats === 1
              ? 1
              : Math.min(4, 2 + Math.floor(2 * Math.sqrt(chats / max)));
        column.push({
          key,
          chats,
          level,
          future,
          label: `${formatDayLabel(key)} — ${chats} chat${chats === 1 ? "" : "s"} started`,
        });
      }
      built.push(column);
    }
    return { cells: built, maxDaily: max };
  }, [summary]);

  const loading = summary === null;
  const failed = summary !== null && Boolean(summary.error);
  const hasChats = (summary?.totalChats ?? 0) > 0;
  const delay = (week: number, weekday: number) =>
    reduceMotion ? 0 : Math.min(0.6, (week * 7 + weekday) * 0.003);

  return (
    <div aria-live="polite" className="min-w-0">
      <div
        className="grid max-w-[420px] gap-[3px]"
        style={{
          gridTemplateColumns: `repeat(${WEEKS}, minmax(0, 1fr))`,
          gridTemplateRows: "repeat(7, minmax(0, 1fr))",
          // Cells are emitted week-by-week (column-major); without this,
          // grid auto-flow row-major scrambles every date's position.
          gridAutoFlow: "column",
        }}
        role="img"
        aria-label={
          loading
            ? "Loading chat activity"
            : `Chat activity heatmap for the last ${WEEKS} weeks. ${summary?.totalChats ?? 0} chats started.`
        }
      >
        {cells.flatMap((column, week) =>
          column.map((cell, weekday) =>
            cell.future ? (
              <div key={cell.key} className="aspect-square w-full" />
            ) : (
              <motion.div
                key={cell.key}
                className="aspect-square w-full rounded-[2px]"
                style={{ backgroundColor: LEVEL_COLORS[cell.level] }}
                title={cell.label}
                initial={reduceMotion ? false : { opacity: 0, scale: 0.6 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.18, delay: delay(week, weekday) }}
                whileHover={reduceMotion ? undefined : { scale: 1.35 }}
              />
            ),
          ),
        )}
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <span className="min-w-0 truncate text-[10px] text-[var(--text-faint)]">
          {failed
            ? "Couldn’t load chats from Supabase."
            : loading
              ? (
                <Oval
                  height={16}
                  width={16}
                  color="#4fa94d"
                  wrapperStyle={{}}
                  wrapperClass=""
                  visible={true}
                  ariaLabel="oval-loading"
                  secondaryColor="#121312"
                  strokeWidth={2}
                  strokeWidthSecondary={2}
                />
              )
              : hasChats
                ? `${summary?.totalChats ?? 0} chat${summary?.totalChats === 1 ? "" : "s"} · last ${WEEKS} weeks · peak ${maxDaily}/day`
                : "No Activity yet"}
        </span>
        <span className="ml-auto inline-flex shrink-0 items-center gap-1 font-mono text-[9px] uppercase tracking-wide text-[var(--text-faint)]">
          Less
          {LEVEL_COLORS.map((color) => (
            <span
              key={color}
              className="h-2 w-2 rounded-[2px]"
              style={{ backgroundColor: color }}
            />
          ))}
          More
        </span>
      </div>
    </div>
  );
}
