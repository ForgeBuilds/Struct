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
import { providerFetch } from "../providerConnection";
import { compactHistory, conserveAgentHistory } from "../historyCompaction";
import { quickContextLimit } from "../contextLimits";
import {
  agenticSystemPrompt,
  executeTool,
  ingestNativeChunk,
  isDestructive,
  isToolName,
  nativeAccToCalls,
  parseToolCalls,
  type AgenticActivity,
  type NativeToolAcc,
  type ToolCall,
} from "../agentic";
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
  // Mention boundary: start of text or any non-word, non-@ char before "@"
  // (so "(@Struct)", "hi,@Struct" and "hey @Struct" all count).
  if (/(^|[^\w@])@[\w.-]+/.test(text) === false) return false;
  if (/(^|[^\w@])@agent\b/.test(text)) return true;
  const name = agentName.trim().toLowerCase();
  if (name.length > 0 && text.includes(`@${name}`)) return true;
  const handle = name.split(/\s+/)[0];
  return handle.length >= 3 && new RegExp(`(^|[^\\w@])@${handle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(text);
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
  onActivity?: (activity: AgenticActivity) => void;
  onApproval?: (activity: AgenticActivity) => Promise<boolean>;
}

/**
 * Run one agent turn for a team thread and return the reply text.
 * Throws user-facing errors (missing API key, provider HTTP errors).
 */
export async function runTeamAgentReply(opts: TeamAgentRunOptions): Promise<string> {
  const { team, signal, onActivity, onApproval } = opts;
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
    "Reply as the agent participant in this thread: concise, helpful, and addressed to the team.",
    "",
    agenticSystemPrompt(null),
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

  // Same transport as the main chat: providerFetch goes through Electron's
  // main process (raw renderer fetch is CORS-blocked by most providers),
  // and the bundled FreeLLMAPI router must be started first.
  if (spec.id === "freellmapi" && window.neoDesktop) {
    try {
      await window.neoDesktop.invoke("freellmapi_start");
    } catch (error) {
      throw new Error(
        `Could not start the bundled FreeLLMAPI router: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
  }

  const endpoint = nonStreamingUrl(spec.id, spec.buildUrl(settings));
  for (let round = 0; round < 8; round++) {
    if (signal?.aborted) throw new Error("aborted");
    const body = {
      ...(spec.buildBody(settings, history, { enableTools: true, maxOutputTokens: 2048 }) as Record<
        string,
        unknown
      >),
      stream: false,
    } as Record<string, unknown>;
    delete body.stream_options;

    const timeoutController = new AbortController();
    const timer = window.setTimeout(() => timeoutController.abort(), 120_000);
    const onOuterAbort = () => timeoutController.abort();
    if (signal) {
      if (signal.aborted) timeoutController.abort();
      else signal.addEventListener("abort", onOuterAbort, { once: true });
    }
    let response: Response;
    try {
      response = await providerFetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...buildAuthHeaders(spec, settings.apiKey) },
        body: JSON.stringify(body),
        signal: timeoutController.signal,
      });
    } catch (error) {
      if (signal?.aborted) throw new Error("aborted", { cause: error });
      if (timeoutController.signal.aborted) {
        throw new Error(`The agent request to ${endpoint} timed out after 120 seconds.`, { cause: error });
      }
      throw new Error(`Could not reach ${endpoint}: ${error instanceof Error ? error.message : String(error)}`, {
        cause: error,
      });
    } finally {
      window.clearTimeout(timer);
      signal?.removeEventListener("abort", onOuterAbort);
    }
    if (!response.ok) {
      const detail = (await response.text().catch(() => "")).trim().slice(0, 500);
      throw new Error(`API error (${response.status})${detail ? `: ${detail}` : ""}`);
    }
    const data = (await response.json().catch(() => null)) as unknown;
    if (!data) throw new Error("The provider returned an empty response.");

    const nativeAcc: NativeToolAcc[] = [];
    ingestNativeChunk(data, nativeAcc);
    const nativeCalls = nativeAccToCalls(nativeAcc);
    const text = spec.extractContent(data).trim();
    const textualCalls = text ? parseToolCalls(text) : [];
    const calls: ToolCall[] = nativeCalls.length > 0 ? nativeCalls : textualCalls;
    if (calls.length === 0) {
      if (!text) throw new Error("The agent replied with nothing — try asking again.");
      return text;
    }

    history.push({
      role: "assistant",
      content: text,
      toolCalls: calls.map((call, index) => ({
        id: call.id ?? `team_${round}_${index}`,
        name: call.name,
        arguments: call.arguments,
        thoughtSignature: call.thoughtSignature,
      })),
    });

    for (const [index, call] of calls.entries()) {
      if (!isToolName(call.name)) continue;
      const id = call.id ?? `team_${round}_${index}`;
      const activity: AgenticActivity = {
        id,
        tool: call.name,
        args: call.arguments,
        status: "running",
      };
      onActivity?.(activity);
      if (isDestructive(call.name) && !(await onApproval?.(activity))) {
        onActivity?.({ ...activity, status: "denied", error: "Denied in Teams." });
        history.push({ role: "tool", content: "Tool denied.", toolCallId: id, toolName: call.name });
        continue;
      }
      const result = await executeTool(call.name, call.arguments, null, {
        openPaths: [],
        activePath: null,
      });
      onActivity?.({
        ...activity,
        status: result.ok ? "done" : "error",
        durationMs: 0,
        output: result.output,
        data: result.data,
        ...(result.ok ? {} : { error: result.output }),
      });
      history.push({
        role: "tool",
        content: result.output,
        toolCallId: id,
        toolName: call.name,
        images: result.images,
      });
    }
  }
  throw new Error("The agent reached its Teams tool round limit before producing a final reply.");
}
