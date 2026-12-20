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

import type { AISettings, Message, ToolPermissions } from "./types";
import {
  buildAuthHeaders,
  getProviderSpec,
  historyWithoutImages,
  looksLikeImageError,
  markNoNativeTools,
  markNoVision,
  nativeToolsUnsupported,
  visionUnsupported,
} from "./providers";
import { providerFetch } from "./providerConnection";
import {
  AGENTIC_PROMPT,
  annotateScreenshot,
  executeTool,
  ingestNativeChunk,
  isDestructive,
  isToolName,
  nativeAccToCalls,
  parseToolCalls,
  toolCategory,
  type EditorContext,
  type NativeToolAcc,
  type ToolCall,
  type ToolDesktop,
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
  /** Data URL of the newest screenshot, shown in the activity feed. */
  image?: string;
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
  /** Isolated display name (e.g. ":90") when desktop="virtual" was used. */
  desktop?: string;
}

/** One child's isolated desktop. Implemented by the UI via the native bridge. */
export interface SwarmDesktopSession extends ToolDesktop {
  /** Display name, e.g. ":90". */
  id: string;
  /** Tear down the display and any apps launched on it. */
  dispose: () => Promise<void> | void;
}

export interface SwarmRunOptions {
  settings: AISettings;
  workspaceRoot: string | null;
  editor?: EditorContext;
  /** Whether children may run mutating tools without a per-action prompt. */
  autoApprove: boolean;
  /** Read-only allowance: block every mutating tool inside children. */
  readOnly: boolean;
  /** Per-category grants inherited from the parent's Agent permissions. */
  permissions?: ToolPermissions;
  signal: AbortSignal;
  maxOutputTokens?: number;
  concurrency?: number;
  /** Maximum tool rounds per child (default 14). */
  maxRounds?: number;
  /** Create an isolated display for a child when desktop="virtual". */
  createDesktop?: (index: number, role: string) => Promise<SwarmDesktopSession>;
  onEvent?: (event: SwarmEvent) => void;
}

export type SwarmEvent =
  | { type: "agent_start"; index: number; role: string; task: string }
  | { type: "agent_desktop"; index: number; role: string; desktop: string }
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
function childSystemPrompt(
  options: SwarmRunOptions,
  spec: SwarmAgentSpec,
  desktop: SwarmDesktopMode,
): string {
  const desktopNote =
    desktop === "none"
      ? "\n\nDesktop access: none. Do not try to use computer_* tools unless the user explicitly states to do so; solve the task with files, commands and web tools."
      : desktop === "virtual"
        ? "\n\nYou have your own isolated virtual desktop with its own pointer and screen. computer_* tools act only there, never on the user's real screen. A window manager is started when one is installed. Prefer computer_* tools (computer_open_app, computer_screenshot, computer_move, computer_click, computer_type, computer_key) over shell commands for GUI work; if an app fails to launch, the error lists installed GUI apps you can try. A fresh screenshot of your desktop is attached automatically at the start of every round — use it to see the result of your last actions before deciding the next step. Screenshots carry a red grid labelled in REAL desktop coordinates plus a cyan pointer marker: move first (computer_move), check the marker is on target in the next frame, then click with no x/y, then verify the effect in the following frame. Never click raw image pixel numbers — they are downscaled and will miss. The live viewer window does not open automatically: call desktop_show_viewer only if the user's task implies they want to watch you work."
        : "\n\nYou share the user's real desktop with the other agents. Rounds that touch the desktop are serialized automatically. Screenshots carry a red grid labelled in REAL screen coordinates plus a cyan pointer marker and an explicit image→screen mapping: move first, screenshot to verify the marker is on target, then click with no x/y, then screenshot to verify the effect. Never click raw image pixel numbers.";
  return `${options.settings.systemPrompt}

${AGENTIC_PROMPT}

You are "${spec.role}", an independent sub-agent working as part of a parallel swarm.
Your job: ${spec.task}${
    options.readOnly
      ? "\n\nRead-only mode is active: do not modify files. Inspect and report what you would change."
      : ""
  }${desktopNote}

Rules:
- Work only on your assigned task. Do not ask the user questions unless it is truly blocking; make reasonable decisions.
- Use the available tools to inspect and change the workspace when your task requires it.
- Be concise. When finished, reply with a plain-text report: what you found or changed, key file paths, and anything the orchestrator must know.
- You cannot spawn other agents; spawn_agents is disabled for sub-agents.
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
    systemPrompt: childSystemPrompt(options, spec, desktop),
  };
  const history: Message[] = [{ role: "user", content: spec.task }];
  const spec$ = getProviderSpec(settings);
  const endpoint = nonStreamingUrl(spec$.id, spec$.buildUrl(settings));
  const headers = {
    "Content-Type": "application/json",
    ...buildAuthHeaders(spec$, settings.apiKey),
  };
  const allowList = spec.tools?.length ? new Set(spec.tools) : null;

  // A virtual desktop is created lazily, only when the child actually asks to
  // touch a screen. Pure research agents never pay for an Xvfb server.
  const desktopHolder: { session: SwarmDesktopSession | null } = { session: null };
  const getDesktop = async (): Promise<SwarmDesktopSession> => {
    if (desktopHolder.session) return desktopHolder.session;
    if (!options.createDesktop) {
      throw new Error(
        "Virtual desktops are not available in this environment. Use desktop=\"shared\" or desktop=\"none\".",
      );
    }
    const session = await options.createDesktop(index, role);
    desktopHolder.session = session;
    options.onEvent?.({ type: "agent_desktop", index, role, desktop: session.id });
    return session;
  };
  const withDesktop = (result: SwarmAgentResult): SwarmAgentResult =>
    desktopHolder.session ? { ...result, desktop: desktopHolder.session.id } : result;

  let rounds = 0;
  const roundLimit = Math.max(1, Math.min(40, Math.round(options.maxRounds ?? MAX_CHILD_ROUNDS)));
  // Self-healing flags: some models reject images or native tool calls outright.
  // Both are remembered per model so later children skip the failing shape.
  let noVision = visionUnsupported(settings);
  let enableTools = !nativeToolsUnsupported(settings);
  // Latest auto-captured screen, refreshed before every round so a desktop
  // agent always sees the current state instead of acting on a stale shot.
  let screenMessage: Message | null = null;
  const captureScreen = async () => {
    if (noVision) return;
    try {
      // In virtual mode the desktop is this agent's eyes: create it eagerly
      // so even the FIRST round already sees the (blank) screen instead of
      // acting blind until some tool happens to create it.
      const session =
        desktop === "virtual" ? await getDesktop() : desktopHolder.session;
      if (!session) return;
      const shot = await session.invoke<{
        dataUrl?: string;
        width?: number;
        height?: number;
        desktop?: { width: number; height: number };
        pointer?: { x: number; y: number };
      }>("virtual_frame", { maxWidth: 1024 });
      if (!shot?.dataUrl) return;
      const deskW = shot.desktop?.width ?? 1280;
      const deskH = shot.desktop?.height ?? 800;
      const imgW = shot.width ?? deskW;
      const imgH = shot.height ?? deskH;
      const scaleX = deskW / Math.max(1, imgW);
      const scaleY = deskH / Math.max(1, imgH);
      const annotated = await annotateScreenshot(shot.dataUrl, {
        screenWidth: deskW,
        screenHeight: deskH,
        pointer: shot.pointer ?? null,
      });
      const pointerText = shot.pointer
        ? ` The pointer is at desktop (${Math.round(shot.pointer.x)},${Math.round(shot.pointer.y)}) — the cyan marker in the image.`
        : "";
      screenMessage = {
        role: "user",
        content:
          `Current screen of your virtual desktop (captured automatically just now). ` +
          `The image is ${imgW}x${imgH} but the real desktop is ${deskW}x${deskH}: ` +
          `desktop x = imageX * ${scaleX.toFixed(3)}, desktop y = imageY * ${scaleY.toFixed(3)}. ` +
          `The red grid labels are already REAL desktop coordinates${pointerText} ` +
          `Use this frame to see the result of your last actions before deciding the next step. ` +
          `If your previous click missed, correct by the offset between the cyan pointer marker and the target — do not repeat the same coordinates.`,
        images: [annotated],
      };
    } catch {
      /* desktop gone or capture failed: keep the last screen */
    }
  };
  const buildBody = () => {
    const messages = noVision ? historyWithoutImages(history) : history;
    const withScreen = screenMessage && !noVision ? [...messages, screenMessage] : messages;
    const body: Record<string, unknown> = {
      ...(spec$.buildBody(settings, withScreen, {
        enableTools,
        maxOutputTokens: options.maxOutputTokens ?? 4096,
      }) as Record<string, unknown>),
      stream: false,
    };
    delete body.stream_options;
    return body;
  };
  const send = async (): Promise<Response> => {
    try {
      return await providerFetch(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify(buildBody()),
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
  };
  options.onEvent?.({ type: "agent_start", index, role, task: spec.task });

  try {
    for (; rounds < roundLimit; rounds++) {
      if (options.signal.aborted) throw new Error("aborted");

      // Refresh the desktop frame so the model sees the screen after the
      // previous round's actions (only once a virtual desktop exists).
      await captureScreen();

      let response = await send();

      // Retry at most twice: once without images, once without native tools.
      for (let heal = 0; heal < 2 && !response.ok; heal++) {
        const detail = await response.clone().text().catch(() => "");
        if (
          !noVision &&
          (screenMessage || history.some((m) => m.images?.length)) &&
          looksLikeImageError(response.status, detail)
        ) {
          noVision = true;
          markNoVision(settings);
        } else if (enableTools && response.status === 400 && /does not support tools/i.test(detail)) {
          enableTools = false;
          markNoNativeTools(settings);
        } else {
          break;
        }
        response = await send();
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
        return withDesktop({
          index,
          role,
          task: spec.task,
          ok: true,
          output: text.trim(),
          rounds: rounds + 1,
          tools: trace,
        });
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
          const result = await runChildTool(
            call,
            desktop,
            options,
            allowList,
            desktop === "virtual" ? getDesktop : null,
            noVision,
          );
          options.onEvent?.({
            type: "agent_tool",
            index,
            name: call.name,
            arguments: call.arguments,
            ok: result.ok,
          });
          if (trace.length < TRACE_TOOL_LIMIT) {
            const thumb =
              result.data && typeof result.data === "object"
                ? (
                    result.data as {
                      screenshot?: { thumbUrl?: string };
                    }
                  ).screenshot?.thumbUrl
                : undefined;
            // Keep only the newest frame so the activity payload stays small.
            if (result.images?.length) {
              for (const t of trace) delete t.image;
            }
            trace.push({
              name: call.name,
              arguments: call.arguments,
              ok: result.ok,
              output: result.output.slice(0, TRACE_OUTPUT_LIMIT),
              ...(thumb ? { image: thumb } : {}),
            });
          }
          const output =
            result.output.length > TOOL_OUTPUT_LIMIT
              ? `${result.output.slice(0, TOOL_OUTPUT_LIMIT)}\n…[truncated]`
              : result.output;
          // Only the newest screenshot needs to be replayed; keeping every
          // frame would explode the child's context and token usage.
          if (result.images?.length) {
            for (const message of history) {
              if (message.images?.length) delete message.images;
            }
          }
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
    return withDesktop({
      index,
      role,
      task: spec.task,
      ok: false,
      output: "",
      rounds,
      tools: trace,
      error: `Stopped after ${roundLimit} tool rounds without a final answer.`,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    options.onEvent?.({ type: "agent_error", index, role, error: message });
    return withDesktop({
      index,
      role,
      task: spec.task,
      ok: false,
      output: "",
      rounds,
      tools: trace,
      error: message,
    });
  } finally {
    const session = desktopHolder.session;
    if (session) {
      try {
        await session.dispose();
      } catch {
        /* best effort: the display must not outlive its agent */
      }
    }
  }
}

async function runChildTool(
  call: ToolCall,
  desktop: SwarmDesktopMode,
  options: SwarmRunOptions,
  allowList: Set<string> | null,
  getDesktop: (() => Promise<SwarmDesktopSession>) | null,
  noVision: boolean,
): Promise<ToolResult> {
  if (call.name === "spawn_agents") {
    return { ok: false, output: "Sub-agents cannot spawn other sub-agents." };
  }
  if (call.name.startsWith("mcp_")) {
    return {
      ok: false,
      output:
        "MCP tools are not available inside sub-agents yet. Use the built-in tools, or report what you need from the MCP server.",
    };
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
  if (!options.readOnly && options.permissions) {
    const category = toolCategory(call.name);
    if (category !== "other" && options.permissions[category] === false) {
      return {
        ok: false,
        output: `The "${category}" tool category is disabled in Agent permissions, so this tool was not executed. Report what you would do instead.`,
      };
    }
  }
  if (isDestructive(call.name) && !options.autoApprove) {
    return {
      ok: false,
      output:
        "This operation needs user approval and sub-agents cannot request it. Report the proposed action instead.",
    };
  }
  // Shell commands in a virtual-desktop swarm belong to that desktop: GUI
  // launches from the shell would otherwise open on the user's real screen.
  if (call.name === "run_command" && desktop === "virtual" && getDesktop) {
    try {
      const session = await getDesktop();
      const command = String(call.arguments.command ?? "");
      if (command && !/\bDISPLAY=/.test(command)) {
        call = {
          ...call,
          arguments: {
            ...call.arguments,
            command: `DISPLAY=${session.id} WAYLAND_DISPLAY= ${command}`,
          },
        };
      }
    } catch {
      /* no desktop available: run the command unchanged */
    }
  }
  if (desktop === "virtual" && call.name.startsWith("computer_") && getDesktop) {
    try {
      const session = await getDesktop();
      return await executeTool(
        call.name,
        call.arguments,
        options.workspaceRoot,
        options.editor,
        undefined,
        session,
        { noVision },
      );
    } catch (error) {
      return {
        ok: false,
        output: `Virtual desktop unavailable: ${
          error instanceof Error ? error.message : String(error)
        }`,
      };
    }
  }
  try {
    return await executeTool(call.name, call.arguments, options.workspaceRoot, options.editor, undefined, undefined, { noVision });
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

  if (desktop === "virtual" && !options.createDesktop) {
    return {
      ok: false,
      output:
        "Virtual desktops need a display backend that this environment does not provide. " +
        'Re-run with desktop="shared" to use the real pointer, or desktop="none" for no desktop access.',
      data: { agents: [] },
    };
  }

  const concurrency = Math.max(
    1,
    Math.min(MAX_AGENTS, Math.round(options.concurrency ?? DEFAULT_CONCURRENCY)),
  );
  const requestedRounds = Math.round(Number(args.max_rounds));
  const childOptions =
    Number.isFinite(requestedRounds) && requestedRounds > 0
      ? { ...options, maxRounds: Math.min(40, Math.max(1, requestedRounds)) }
      : options;
  const agents = await mapPool(specs, concurrency, (spec, index) =>
    runChildAgent(spec, index, childOptions, desktop),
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
