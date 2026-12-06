/*
 * Author: madhusudhan
 * Check the LICENSE in the GitHub repo (https://github.com/Lumorix-studios/Struct) for more information on permissions to use this code.
 */

/**
 * Cooperative sub-agent swarms.
 *
 * The orchestrator model calls `spawn_agents` with a list of tasks. Every task
 * runs as an independent agent loop with its own conversation, its own tool
 * calls and its own (non-streaming) provider requests. Children run in
 * parallel over the same workspace, then their reports are handed back to the
 * orchestrator, which merges them into the final answer.
 *
 * This module is deliberately UI-free: `App.tsx` supplies the settings,
 * workspace root and approval policy, and consumes a structured trace for the
 * activity feed. That keeps the runner reusable for future desktop-isolated
 * agents.
 */

import type { AISettings, Message } from "./types";
import { buildAuthHeaders, getProviderSpec } from "./providers";
import { providerFetch } from "./providerConnection";
import {
  executeTool,
  ingestNativeChunk,
  isDestructive,
  isToolName,
  nativeAccToCalls,
  parseToolCalls,
  type EditorContext,
  type NativeToolAcc,
  type ToolCall,
  type ToolResult,
} from "./agentic";

const MAX_CHILD_ROUNDS = 14;
const MAX_AGENTS = 8;
const DEFAULT_CONCURRENCY = 4;
/** Cap a single tool result before it is fed back to the child model. */
const TOOL_OUTPUT_LIMIT = 8000;
/** Cap each child's report before it is fed back to the orchestrator. */
const REPORT_LIMIT = 7000;
/** Cap the structured trace stored in the activity feed. */
const TRACE_TOOL_LIMIT = 60;
const TRACE_OUTPUT_LIMIT = 2500;

/**
 * Serializes rounds that touch the real desktop. The uinput helper already
 * serializes individual commands, but two agents' sequences could still
 * interleave (A moves, B moves, A clicks → the click lands in the wrong
 * place). This in-process chain keeps each round's desktop actions contiguous.
 */
let desktopLock: Promise<void> = Promise.resolve();

function withDesktopLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = desktopLock.then(fn, fn);
  desktopLock = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export type SwarmDesktopMode = "shared" | "none" | "virtual";

export interface SwarmAgentSpec {
  /** Short role label, e.g. "researcher" or "reviewer". */
  role?: string;
  /** The concrete task this child must complete. */
  task: string;
  /** Optional allowlist of tool names (defaults to every built-in tool). */
  tools?: string[];
}

export interface SwarmToolTrace {
  name: string;
  arguments: Record<string, unknown>;
  ok: boolean;
  output: string;
}

export interface SwarmAgentResult {
  index: number;
  role: string;
  task: string;
  ok: boolean;
  output: string;
  rounds: number;
  tools: SwarmToolTrace[];
  error?: string;
}

export interface SwarmRunOptions {
  settings: AISettings;
  workspaceRoot: string | null;
  editor?: EditorContext;
  /** Whether children may run mutating tools without a per-action prompt. */
  autoApprove: boolean;
  /** Read-only allowance: block every mutating tool inside children. */
  readOnly: boolean;
  signal: AbortSignal;
  maxOutputTokens?: number;
  concurrency?: number;
  onEvent?: (event: SwarmEvent) => void;
}

export type SwarmEvent =
  | { type: "agent_start"; index: number; role: string; task: string }
  | {
      type: "agent_tool";
      index: number;
      name: string;
      arguments: Record<string, unknown>;
      ok: boolean;
    }
  | { type: "agent_done"; index: number; role: string; ok: boolean; rounds: number }
  | { type: "agent_error"; index: number; role: string; error: string };

export interface SwarmOutcome extends ToolResult {
  data: { agents: SwarmAgentResult[] };
}

/* ── Request parsing ──────────────────────────────────────────────────────── */

function normalizeSpecs(args: Record<string, unknown>): SwarmAgentSpec[] {
  const raw = Array.isArray(args.agents) ? args.agents : [];
  const specs: SwarmAgentSpec[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const task = typeof obj.task === "string" ? obj.task.trim() : "";
    if (!task) continue;
    const role =
      typeof obj.role === "string" && obj.role.trim() ? obj.role.trim() : `agent ${specs.length + 1}`;
    const tools = Array.isArray(obj.tools)
      ? obj.tools.filter((t): t is string => typeof t === "string" && t.trim().length > 0)
      : undefined;
    specs.push({ role, task, tools });
  }
  // A bare `task` + `count` is convenient for simple fan-out.
  if (specs.length === 0 && typeof args.task === "string" && args.task.trim()) {
    const count = Math.max(1, Math.min(MAX_AGENTS, Math.round(Number(args.count) || 1)));
    for (let i = 0; i < count; i++) {
      specs.push({
        role: count > 1 ? `agent ${i + 1}` : "agent",
        task: String(args.task).trim(),
      });
    }
  }
  return specs.slice(0, MAX_AGENTS);
}

function parseDesktopMode(value: unknown): SwarmDesktopMode {
  if (value === "none" || value === "virtual") return value;
  return "shared";
}

/* ── Provider helpers ─────────────────────────────────────────────────────── */

/** Google's streaming endpoint is different from its one-shot endpoint. */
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
//agent reads the basic system prompt to understand the rules
function childSystemPrompt(options: SwarmRunOptions, spec: SwarmAgentSpec): string {
  return `${options.settings.systemPrompt}

You are "${spec.role}", an independent sub-agent working as part of a parallel swarm.
Your job: ${spec.task}

Rules:
- Work only on your assigned task. Do not ask the user questions unless you really need to and if its important; make reasonable decisions.
- Use the available tools to inspect and change the workspace when your task requires it.
- Be concise. When finished, reply with a plain-text report: what you found or changed, key file paths, and anything the orchestrator must know.
- Never try to spawn other agents unless with explicit permission from the user of if it is absolutely important to do so.
- If native tool calls are unavailable, emit them exactly as:
  <tool_call>{"name": "read_file", "arguments": {"path": "src/App.tsx"}}</tool_call>`;
}

function isKnownTool(name: string): boolean {
  return isToolName(name) || name.startsWith("mcp_");
}

function uniqueCalls(calls: ToolCall[]): ToolCall[] {
  const seen = new Set<string>();
  const out: ToolCall[] = [];
  for (const call of calls) {
    if (!isKnownTool(call.name)) continue;
    const key = `${call.name}:${JSON.stringify(call.arguments)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(call);
  }
  return out;
}

/* ── One child agent */

async function runChildAgent(
  spec: SwarmAgentSpec,
  index: number,
  options: SwarmRunOptions,
  desktop: SwarmDesktopMode,
): Promise<SwarmAgentResult> {
  const role = spec.role ?? `agent ${index + 1}`;
  const trace: SwarmToolTrace[] = [];
  const settings: AISettings = {
    ...options.settings,
    systemPrompt: childSystemPrompt(options, spec),
  };
  const history: Message[] = [{ role: "user", content: spec.task }];
  const spec$ = getProviderSpec(settings);
  const endpoint = nonStreamingUrl(spec$.id, spec$.buildUrl(settings));
  const headers = {
    "Content-Type": "application/json",
    ...buildAuthHeaders(spec$, settings.apiKey),
  };
  const allowList = spec.tools?.length ? new Set(spec.tools) : null;

  let rounds = 0;
  options.onEvent?.({ type: "agent_start", index, role, task: spec.task });

  try {
    for (; rounds < MAX_CHILD_ROUNDS; rounds++) {
      if (options.signal.aborted) throw new Error("aborted");

      const body: Record<string, unknown> = {
        ...(spec$.buildBody(settings, history, {
          enableTools: true,
          maxOutputTokens: options.maxOutputTokens ?? 4096,
        }) as Record<string, unknown>),
        stream: false,
      };
      delete body.stream_options;

      let response: Response;
      try {
        response = await providerFetch(endpoint, {
          method: "POST",
          headers,
          body: JSON.stringify(body),
          signal: options.signal,
        });
      } catch (error) {
        if (options.signal.aborted) {
          throw new Error("aborted", { cause: error });
        }
        throw new Error(
          `Could not reach ${endpoint}: ${error instanceof Error ? error.message : String(error)}`,
          { cause: error },
        );
      }

      if (!response.ok) {
        const detail = await response.text().catch(() => "");
        const trimmed = detail.trim().slice(0, 500);
        throw new Error(
          `API error (${response.status})${trimmed ? `: ${trimmed}` : ""}`,
        );
      }

      const data = (await response.json().catch(() => null)) as unknown;
      if (!data) throw new Error("The provider returned an empty response.");

      const acc: NativeToolAcc[] = [];
      ingestNativeChunk(data, acc);
      const text = spec$.extractContent(data) ?? "";
      const calls = uniqueCalls([...nativeAccToCalls(acc), ...parseToolCalls(text)]);

      if (calls.length === 0) {
        options.onEvent?.({ type: "agent_done", index, role, ok: true, rounds: rounds + 1 });
        return {
          index,
          role,
          task: spec.task,
          ok: true,
          output: text.trim(),
          rounds: rounds + 1,
          tools: trace,
        };
      }

      const withIds = calls.map((call, i) => ({
        ...call,
        id: call.id ?? `swarm_${index}_${rounds}_${i}`,
      }));
      history.push({
        role: "assistant",
        content: text,
        toolCalls: withIds.map((call) => ({
          id: call.id,
          name: call.name,
          arguments: call.arguments,
          ...(call.thoughtSignature ? { thoughtSignature: call.thoughtSignature } : {}),
        })),
      });

      const runRound = async () => {
        for (const call of withIds) {
          const result = await runChildTool(call, desktop, options, allowList);
          options.onEvent?.({
            type: "agent_tool",
            index,
            name: call.name,
            arguments: call.arguments,
            ok: result.ok,
          });
          if (trace.length < TRACE_TOOL_LIMIT) {
            trace.push({
              name: call.name,
              arguments: call.arguments,
              ok: result.ok,
              output: result.output.slice(0, TRACE_OUTPUT_LIMIT),
            });
          }
          const output =
            result.output.length > TOOL_OUTPUT_LIMIT
              ? `${result.output.slice(0, TOOL_OUTPUT_LIMIT)}\n…[truncated]`
              : result.output;
          history.push({
            role: "tool",
            content: output,
            toolCallId: call.id,
            toolName: call.name,
            ...(result.images?.length ? { images: result.images } : {}),
          });
        }
      };

      // There is only one real pointer. Serialize a round that touches the
      // desktop so agent A's move+click cannot be split by agent B's move.
      if (desktop === "shared" && withIds.some((call) => call.name.startsWith("computer_"))) {
        await withDesktopLock(runRound);
      } else {
        await runRound();
      }
    }

    options.onEvent?.({ type: "agent_done", index, role, ok: false, rounds });
    return {
      index,
      role,
      task: spec.task,
      ok: false,
      output: "",
      rounds,
      tools: trace,
      error: `Stopped after ${MAX_CHILD_ROUNDS} tool rounds without a final answer.`,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    options.onEvent?.({ type: "agent_error", index, role, error: message });
    return {
      index,
      role,
      task: spec.task,
      ok: false,
      output: "",
      rounds,
      tools: trace,
      error: message,
    };
  }
}

async function runChildTool(
  call: ToolCall,
  desktop: SwarmDesktopMode,
  options: SwarmRunOptions,
  allowList: Set<string> | null,
): Promise<ToolResult> {
  if (call.name === "spawn_agents") {
    return { ok: false, output: "Sub-agents cannot spawn other sub-agents." };
  }
  if (allowList && !allowList.has(call.name)) {
    return {
      ok: false,
      output: `Tool "${call.name}" is not enabled for this sub-agent. Allowed tools: ${[
        ...allowList,
      ].join(", ")}.`,
    };
  }
  if (desktop === "none" && call.name.startsWith("computer_")) {
    return {
      ok: false,
      output:
        "Desktop control is disabled for this swarm. Set desktop=\"shared\" to let sub-agents use the mouse and screen.",
    };
  }
  if (options.readOnly && isDestructive(call.name)) {
    return {
      ok: false,
      output:
        "Read-only mode is active, so this mutating tool was not executed. Report what you would change instead.",
    };
  }
  if (isDestructive(call.name) && !options.autoApprove) {
    return {
      ok: false,
      output:
        "This operation needs user approval and sub-agents cannot request it. Report the proposed action instead.",
    };
  }
  try {
    return await executeTool(call.name, call.arguments, options.workspaceRoot, options.editor);
  } catch (error) {
    return {
      ok: false,
      output: `Tool "${call.name}" failed: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

/* ── Parallel pool ────────────────────────────────────────────────────────── */

async function mapPool<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const width = Math.max(1, Math.min(limit, items.length));
  const workers = Array.from({ length: width }, async () => {
    for (;;) {
      const index = next++;
      if (index >= items.length) return;
      results[index] = await fn(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}

/* ── Entry point ──────────────────────────────────────────────────────────── */

export async function runSwarm(
  args: Record<string, unknown>,
  options: SwarmRunOptions,
): Promise<SwarmOutcome> {
  const specs = normalizeSpecs(args);
  const desktop = parseDesktopMode(args.desktop);

  if (specs.length === 0) {
    return {
      ok: false,
      output:
        'spawn_agents needs at least one agent with a task, e.g. {"agents":[{"role":"researcher","task":"…"}]}.',
      data: { agents: [] },
    };
  }

  if (desktop === "virtual") {
    return {
      ok: false,
      output:
        "Virtual desktops are not available on this machine yet. They require the `xvfb` package " +
        "(sudo apt install xvfb) so each sub-agent can have its own isolated screen and pointer. " +
        'Re-run with desktop="shared" to use the real pointer, or desktop="none" for no desktop access.',
      data: { agents: [] },
    };
  }

  const concurrency = Math.max(
    1,
    Math.min(MAX_AGENTS, Math.round(options.concurrency ?? DEFAULT_CONCURRENCY)),
  );
  const agents = await mapPool(specs, concurrency, (spec, index) =>
    runChildAgent(spec, index, options, desktop),
  );

  const ok = agents.every((agent) => agent.ok);
  const sections = agents.map((agent) => {
    const header = `### ${agent.role} — ${agent.ok ? "completed" : "failed"}`;
    const body = agent.ok
      ? agent.output || "(no report)"
      : agent.error ?? "(no output)";
    const report =
      body.length > REPORT_LIMIT ? `${body.slice(0, REPORT_LIMIT)}\n…[truncated]` : body;
    return `${header}\n${report}`;
  });

  const succeeded = agents.filter((agent) => agent.ok).length;
  return {
    ok,
    output:
      `Spawned ${agents.length} sub-agent(s); ${succeeded} completed. ` +
      `Reports:\n\n${sections.join("\n\n")}`,
    data: { agents },
  };
}
