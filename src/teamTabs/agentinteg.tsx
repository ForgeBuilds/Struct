/*
 * Author: F-AI
 * Check the LICENSE in the GitHub repo (https://github.com/f-ai-labs/Struct) for more information on permissions to use this code.
 */
/**
 * Agent integration for the Teams tab.
 *
 * The team's agent is the signed-in user's own configured model/provider
 * (same settings as the main chat). When a thread message targets the
 * agent — via the "@agent" toggle in the composer or an @mention — this
 * module runs one turn: it maps the thread onto provider history, applies
 * the same local token conservation/compaction as the main agent loop
 * (historyCompaction.ts), sends a single non-streaming request through the
 * provider spec, and returns the reply text for chatthread.tsx to post
 * back into the thread as an agent message.
 */

import type { AISettings, Message } from "../types";
import { buildAuthHeaders, getProviderSpec } from "../providers";
import { compactHistory, conserveAgentHistory } from "../historyCompaction";
import { quickContextLimit } from "../contextLimits";
import type { Team, ThreadMessage } from "./assis";

/** Google's streaming endpoint differs from its one-shot endpoint. */
function nonStreamingUrl(id: string, url: string): string {
  if (id !== "google") return url;
  try {
    const parsed = new URL(url);
    parsed.pathname = parsed.pathname.replace("streamGenerateContent", "generateContent");
    parsed.searchParams.delete("alt");
    return parsed.toString();
  } catch {
    return url;
  }
}

/** True when a message @tags the agent (@agent, @<agent name>, @<first word>) — Meta AI style. */
export function targetsAgent(content: string, agentName: string): boolean {
  const text = content.toLowerCase();
  if (/(^|\s)@[\w.-]+/.test(text) === false) return false;
  if (/(^|\s)@agent\b/.test(text)) return true;
  const name = agentName.trim().toLowerCase();
  if (name.length > 0 && text.includes(`@${name}`)) return true;
  const handle = name.split(/\s+/)[0];
  return handle.length >= 3 && new RegExp(`(^|\\s)@${handle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(text);
}

/** Map thread messages onto provider history for one agent turn. */
export function threadToHistory(messages: ThreadMessage[]): Message[] {
  return messages.map((message) => {
    if (message.authorKind === "agent") {
      return { role: "assistant" as const, content: message.content };
    }
    const prefix = message.targetAgent ? "[addressing you] " : "";
    return {
      role: "user" as const,
      content: `${prefix}${message.authorName}: ${message.content}`,
    };
  });
}

export interface TeamAgentRunOptions {
  settings: AISettings;
  team: Team;
  /** Thread title, for context. */
  threadTitle: string;
  messages: ThreadMessage[];
  signal?: AbortSignal;
}

/**
 * Run one agent turn for a team thread and return the reply text.
 * Throws user-facing errors (missing API key, provider HTTP errors).
 */
export async function runTeamAgentReply(opts: TeamAgentRunOptions): Promise<string> {
  const { team, signal } = opts;
  const spec = getProviderSpec(opts.settings);
  if (spec.needsAuth && !opts.settings.apiKey?.trim()) {
    throw new Error(`Add an API key for ${spec.label} in Settings before asking the team agent.`);
  }

  const persona = [
    opts.settings.systemPrompt,
    "",
    `You are "${team.agentName}", the agent member of the Struct team "${team.name}".`,
    team.description ? `Team: ${team.description}` : "",
    team.agentInstructions ? `Your team instructions:\n${team.agentInstructions}` : "",
    `Current thread: "${opts.threadTitle}". Other people (and you, in earlier turns) are posting in it; their names prefix their messages.`,
    "Reply as the agent participant in this thread: concise, helpful, and addressed to the team. " +
      "Do not claim to have run tools or changed files — in Teams you answer in chat only; file/command work happens in the main Agent view.",
  ]
    .filter(Boolean)
    .join("\n");

  const settings: AISettings = { ...opts.settings, systemPrompt: persona };
  let history = threadToHistory(opts.messages);

  // Same local pipeline as the main loop: conserve, then compact to the window.
  const conserved = conserveAgentHistory(history);
  if (conserved !== history) history = conserved;
  const limit = quickContextLimit(opts.settings).limit;
  const compaction = compactHistory(history, limit);
  if (compaction.compacted) history = compaction.history;

  const body = {
    ...(spec.buildBody(settings, history, { enableTools: false, maxOutputTokens: 2048 }) as Record<
      string,
      unknown
    >),
    stream: false,
  } as Record<string, unknown>;
  delete body.stream_options;

  const endpoint = nonStreamingUrl(spec.id, spec.buildUrl(settings));
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...buildAuthHeaders(spec, settings.apiKey) },
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw new Error("aborted", { cause: error });
    throw new Error(`Could not reach ${endpoint}: ${error instanceof Error ? error.message : String(error)}`, {
      cause: error,
    });
  }
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).trim().slice(0, 500);
    throw new Error(`API error (${response.status})${detail ? `: ${detail}` : ""}`);
  }
  const data = (await response.json().catch(() => null)) as unknown;
  if (!data) throw new Error("The provider returned an empty response.");
  const text = spec.extractContent(data).trim();
  if (!text) throw new Error("The agent replied with nothing — try asking again.");
  return text;
}
