/**
 * Token conservation for the desktop agent loop.
 *
 * The provider conversation grows with every tool round, and the whole thing
 * is resent on each request. Two levers keep that cheap:
 *
 *  - `conserveAgentHistory` shrinks what is already in the history: older tool
 *    output is trimmed in tiers, duplicate tool output is stubbed, stale
 *    screenshots are dropped, and old assistant/user prose is shortened.
 *  - `compactHistory` drops the oldest middle turns once the conversation
 *    nears the model's context window, leaving a digest marker so the model
 *    knows what happened.
 *
 * Both are pure functions over a message list, so the visible chat is never
 * touched — only the copy sent to the provider.
 */

import type { Message } from "./types";

const estimate = (text: string | undefined) => Math.ceil((text?.length ?? 0) / 4);
/** Rough per-image cost; base64 length is not proportional to image tokens. */
const IMAGE_TOKEN_ESTIMATE = 1200;

/** Rough token count of a message list (4 chars ≈ 1 token). */
export function estimateHistoryTokens(history: Message[]): number {
  let total = 0;
  for (const message of history) {
    total += estimate(message.content);
    if (message.toolCalls) total += estimate(JSON.stringify(message.toolCalls));
    if (message.context) total += estimate(message.context);
    if (message.images?.length) total += message.images.length * IMAGE_TOKEN_ESTIMATE;
  }
  return total;
}

/* ── Context compaction ─────────────────────────────────────────────── */

export interface CompactOptions {
  /** Fraction of the window that triggers compaction. */
  trigger?: number;
  /** Fraction of the window the retained tail should fit in. */
  target?: number;
  /** Newest messages kept even when they exceed the target budget. */
  minTail?: number;
}

const messageCost = (message: Message): number =>
  estimate(message.content) +
  (message.toolCalls ? estimate(JSON.stringify(message.toolCalls)) : 0) +
  (message.context ? estimate(message.context) : 0) +
  (message.images?.length ?? 0) * IMAGE_TOKEN_ESTIMATE;

/** One-line summary of the span that is about to be dropped. */
function digestDropped(dropped: Message[]): string {
  if (dropped.length === 0) return "";
  const roles = { user: 0, assistant: 0, tool: 0, system: 0 };
  const tools = new Map<string, number>();
  for (const message of dropped) {
    roles[message.role] += 1;
    if (message.role === "tool") {
      const name = message.toolName ?? "tool";
      tools.set(name, (tools.get(name) ?? 0) + 1);
    }
  }
  const toolSummary = [...tools]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([name, count]) => `${name}×${count}`)
    .join(", ");
  const tokens = estimateHistoryTokens(dropped);
  return (
    `[Earlier context compacted: ${dropped.length} message${dropped.length === 1 ? "" : "s"} ` +
    `(~${tokens} tokens; ${roles.user} user, ${roles.assistant} assistant, ${roles.tool} tool results` +
    `${toolSummary ? `; tools: ${toolSummary}` : ""}) were omitted to stay within the context window. ` +
    `Continue from the recent messages below.]`
  );
}

/**
 * Trim the middle of the history once it exceeds `trigger` of the window.
 *
 * Keeps:
 *  - leading system messages and the opening request,
 *  - the newest messages that fit the `target` budget.
 * Tool calls and their tool results are never split, and the dropped span is
 * replaced by a short digest so the model keeps the gist.
 */
export function compactHistory(
  history: Message[],
  maxTokens: number,
  options: CompactOptions = {},
): { history: Message[]; dropped: number; compacted: boolean } {
  const trigger = options.trigger ?? 0.6;
  const target = options.target ?? 0.35;
  const minTail = options.minTail ?? 4;
  if (!Number.isFinite(maxTokens) || maxTokens <= 0) {
    return { history, dropped: 0, compacted: false };
  }
  if (estimateHistoryTokens(history) <= maxTokens * trigger) {
    return { history, dropped: 0, compacted: false };
  }

  // Head: every leading system message plus the opening user request.
  let headEnd = 0;
  while (headEnd < history.length && history[headEnd].role === "system") headEnd += 1;
  const firstUser = history.findIndex((message) => message.role === "user");
  if (firstUser >= 0) headEnd = Math.max(headEnd, firstUser + 1);
  headEnd = Math.max(1, headEnd);
  const head = history.slice(0, headEnd);

  const budget = Math.floor(maxTokens * target);
  let tailStart = history.length;
  let tailTokens = 0;
  while (tailStart > headEnd) {
    const candidate = history[tailStart - 1];
    const cost = messageCost(candidate);
    if (tailTokens + cost > budget && history.length - tailStart >= minTail) break;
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
  const marker: Message = { role: "user", content: digestDropped(history.slice(headEnd, tailStart)) };
  return { history: [...head, marker, ...history.slice(tailStart)], dropped, compacted: true };
}

/* ── In-place history conservation ──────────────────────────────────── */

export interface ConserveOptions {
  /** Newest tool results kept verbatim. */
  keepToolOutputs?: number;
  /** Following tool results trimmed to this many characters. */
  recentToolChars?: number;
  /** How many of those mid-tier results get `recentToolChars`. */
  midToolOutputs?: number;
  /** Older tool results trimmed to this many characters. */
  oldToolChars?: number;
  /** Newest screenshots kept; older ones are dropped. */
  keepImages?: number;
  /** Newest assistant replies kept verbatim. */
  keepAssistantReplies?: number;
  /** Older assistant replies trimmed to this many characters. */
  assistantChars?: number;
  /** Newest user messages whose hidden context is kept verbatim (the first request is always kept). */
  keepUserContexts?: number;
  /** Older user hidden context trimmed to this many characters. */
  userContextChars?: number;
}

/** Deliberately aggressive: optimize for the smallest possible resend. */
const CONSERVE_DEFAULTS: Required<ConserveOptions> = {
  keepToolOutputs: 2,
  recentToolChars: 800,
  midToolOutputs: 3,
  oldToolChars: 160,
  keepImages: 1,
  keepAssistantReplies: 5,
  assistantChars: 300,
  keepUserContexts: 2,
  userContextChars: 300,
};

/** Cheap content fingerprint for duplicate detection. */
function fingerprint(text: string): string {
  let hash = 5381;
  for (let index = 0; index < text.length; index += 1) {
    hash = ((hash << 5) + hash) ^ text.charCodeAt(index);
  }
  return `${text.length}:${hash >>> 0}`;
}

const trim = (text: string, limit: number, note: string): string =>
  text.length > limit ? `${text.slice(0, limit)}\n… (${note})` : text;

/**
 * Shrink what is resent every round: old tool output, duplicate tool output,
 * old screenshots and old prose. Returns the same array reference when nothing
 * needed trimming, so callers can skip replacing their history.
 */
export function conserveAgentHistory(
  history: Message[],
  options: ConserveOptions = {},
): Message[] {
  const o = { ...CONSERVE_DEFAULTS, ...options };
  const out = [...history];
  const seenToolOutputs = new Set<string>();
  const firstUser = history.findIndex((message) => message.role === "user");
  let toolSeen = 0;
  let imageSeen = 0;
  let assistantSeen = 0;
  let userSeen = 0;
  let changed = false;

  for (let index = out.length - 1; index >= 0; index -= 1) {
    const message = out[index];
    let next = message;

    if (message.role === "tool") {
      toolSeen += 1;
      const content = message.content ?? "";
      const key = content.length > 0 ? fingerprint(content) : "";
      if (key && seenToolOutputs.has(key)) {
        // Newest copy wins; earlier identical results become a stub.
        next = { ...next, content: "[duplicate tool output omitted to save tokens]" };
      } else {
        if (key) seenToolOutputs.add(key);
        const limit =
          toolSeen <= o.keepToolOutputs
            ? Number.POSITIVE_INFINITY
            : toolSeen <= o.keepToolOutputs + o.midToolOutputs
              ? o.recentToolChars
              : o.oldToolChars;
        if (content.length > limit) {
          next = { ...next, content: trim(content, limit, "older tool output trimmed to save tokens") };
        }
      }
    }

    if (message.images?.length) {
      imageSeen += 1;
      if (imageSeen > o.keepImages) {
        next = {
          ...next,
          images: undefined,
          content: `${next.content}${next.content ? "\n" : ""}[older image omitted to save tokens]`,
        };
      }
    }

    if (message.role === "assistant") {
      assistantSeen += 1;
      if (assistantSeen > o.keepAssistantReplies) {
        next = { ...next, content: trim(next.content ?? "", o.assistantChars, "older reply trimmed") };
      }
    }

    if (message.role === "user") {
      userSeen += 1;
      // The opening request carries the task; never trim its context.
      if (index !== firstUser && userSeen > o.keepUserContexts && next.context) {
        next = { ...next, context: trim(next.context, o.userContextChars, "older attached context trimmed") };
      }
    }

    if (next !== message) {
      out[index] = next;
      changed = true;
    }
  }

  return changed ? out : history;
}
