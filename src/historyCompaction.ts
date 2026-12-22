/**
 * Automatic context compaction for the desktop agent loop.
 *
 * The provider conversation grows with every tool round. When it nears the
 * model's context window we drop the oldest middle turns (keeping the opening
 * request and the most recent work) and leave an explicit marker, so long
 * sessions keep functioning instead of overflowing.
 */

import type { Message } from "./types";

const estimate = (text: string | undefined) => Math.ceil((text?.length ?? 0) / 4);

/** Rough token count of a message list (4 chars ≈ 1 token). */
export function estimateHistoryTokens(history: Message[]): number {
  let total = 0;
  for (const message of history) {
    total += estimate(message.content);
    if (message.toolCalls) total += estimate(JSON.stringify(message.toolCalls));
    if (message.context) total += estimate(message.context);
  }
  return total;
}

/**
 * Trim the middle of the history when it exceeds 70% of the window.
 *
 * Keeps:
 *  - the leading messages up to and including the first user request,
 *  - the newest messages that fit the 50% target budget.
 * Tool calls and their tool results are never split.
 */
export function compactHistory(
  history: Message[],
  maxTokens: number,
): { history: Message[]; dropped: number; compacted: boolean } {
  if (!Number.isFinite(maxTokens) || maxTokens <= 0) {
    return { history, dropped: 0, compacted: false };
  }
  if (estimateHistoryTokens(history) <= maxTokens * 0.7) {
    return { history, dropped: 0, compacted: false };
  }

  const firstUser = history.findIndex((message) => message.role === "user");
  const headEnd = Math.max(1, firstUser + 1);
  const head = history.slice(0, headEnd);

  const budget = Math.floor(maxTokens * 0.5);
  let tailStart = history.length;
  let tailTokens = 0;
  while (tailStart > headEnd) {
    const candidate = history[tailStart - 1];
    const cost =
      estimate(candidate.content) +
      (candidate.toolCalls ? estimate(JSON.stringify(candidate.toolCalls)) : 0);
    if (tailTokens + cost > budget && history.length - tailStart >= 4) break;
    tailTokens += cost;
    tailStart -= 1;
  }

  // Keep tool results attached to the assistant call that produced them.
  while (tailStart > headEnd && history[tailStart]?.role === "tool") {
    tailStart -= 1;
  }
  // …and keep an assistant call if its tool results are kept.
  if (tailStart > headEnd && history[tailStart - 1]?.role === "assistant" && history[tailStart - 1]?.toolCalls) {
    tailStart -= 1;
  }

  if (tailStart <= headEnd) return { history, dropped: 0, compacted: false };
  const dropped = tailStart - headEnd;
  const marker: Message = {
    role: "user",
    content: `[Earlier context compacted: ${dropped} message${dropped === 1 ? "" : "s"} were omitted to stay within the context window. Continue from the recent messages below.]`,
  };
  return { history: [...head, marker, ...history.slice(tailStart)], dropped, compacted: true };
}

const KEEP_TOOL_OUTPUTS = 4;
const TRIMMED_TOOL_CHARS = 600;
const KEEP_IMAGES = 2;

/**
 * Shrink what is resent every round: old tool output and old screenshots.
 * Returns the same array reference when nothing needed trimming.
 */
export function conserveAgentHistory(history: Message[]): Message[] {
  let toolsKept = 0;
  let imagesKept = 0;
  let changed = false;
  const out = [...history];
  for (let index = out.length - 1; index >= 0; index -= 1) {
    const message = out[index];
    if (message.role === "tool") {
      toolsKept += 1;
      if (toolsKept > KEEP_TOOL_OUTPUTS && (message.content?.length ?? 0) > TRIMMED_TOOL_CHARS) {
        out[index] = {
          ...message,
          content: `${(message.content ?? "").slice(0, TRIMMED_TOOL_CHARS)}\n… (older tool output trimmed to save tokens)`,
        };
        changed = true;
      }
    }
    if (message.images?.length) {
      imagesKept += 1;
      if (imagesKept > KEEP_IMAGES) {
        out[index] = { ...message, images: undefined };
        changed = true;
      }
    }
  }
  return changed ? out : history;
}
