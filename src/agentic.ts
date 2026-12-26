/*
 * Author: madhusudhan
 * Check the LICENSE in the GitHub repo (https://github.com/f-ai-labs/Struct) for more information on permissions to use this code.
 */

import { invoke } from "./native";
import type { ToolCategoryId } from "./types";
import { gmailRead, gmailSearch, gmailSend } from "./gmail";
import {
  downloadToWorkspace,
  fetchAsDataUrl,
  hasHiggsfieldClientConfig,
  jobStatus,
  submitGeneration,
  waitForJob,
  type HiggsfieldJob,
  type HiggsfieldModelId,
} from "./higgsfield";
import {
  getMediaEditorApi,
  requestOpenMediaEditor,
  type MediaEditorOps,
  type MediaEditorState,
} from "./mediaEditorState";
import { githubCreateIssue, githubIssues, githubRepos } from "./github";
import type { QnaAnswer, QnaOption, QnaQuestion } from "./utils/QNA";
import {
  spotifyNowPlaying,
  spotifyPlayback,
  spotifyQueueTrack,
  spotifySearch,
  type SpotifyPlaybackAction,
} from "./spotify";

export type ToolName =
  | "read_file"
  | "read_file_range"
  | "write_file"
  | "append_file"
  | "replace_in_file"
  | "edit_file_lines"
  | "delete_file"
  | "delete_dir"
  | "create_dir"
  | "list_dir"
  | "search_files"
  | "rename"
  | "copy_file"
  | "file_info"
  | "run_command"
  | "computer_info"
  | "computer_screenshot"
  | "computer_move"
  | "computer_click"
  | "computer_drag"
  | "computer_ui_tree"
  | "computer_click_element"
  | "computer_close_app"
  | "computer_sequence"
  | "computer_scroll"
  | "computer_type"
  | "computer_key"
  | "computer_open_app"
  | "git_status"
  | "git_diff"
  | "git_commit"
  | "spawn_agents"
  | "get_open_files"
  | "read_active_file"
  | "open_browser_preview"
  | "web_search"
  | "web_fetch"
  | "http_request"
  | "env_info"
  | "analyze_project_structure"
  | "gmail_search"
  | "gmail_read"
  | "gmail_send"
  | "spotify_search"
  | "spotify_now_playing"
  | "spotify_playback"
  | "spotify_queue"
  | "github_repos"
  | "github_issues"
  | "github_create_issue"
  | "higgsfield_generate_image"
  | "higgsfield_generate_video"
  | "higgsfield_job_status"
  | "media_probe"
  | "media_frame"
  | "media_trim"
  | "media_convert"
  | "media_editor_open"
  | "media_editor_snapshot"
  | "media_editor_apply"
  | "media_ai_edit"
  | "media_generate"
  | "desktop_show_viewer"
  | "ask_user";

export interface ToolCall {
  id?: string;
  /** Known tool name, or a dynamic name such as `mcp_<server>_<tool>`. */
  name: string;
  arguments: Record<string, unknown>;
  /** Gemini thinking models: opaque signature that must be echoed back. */
  thoughtSignature?: string;
}

export interface ToolResult {
  ok: boolean;
  output: string;
  data?: unknown; // Structured data for professional UI rendering (e.g., FsEntry[])
  /** Images (data URLs) to replay to vision-capable models with this result. */
  images?: string[];
}

/**
 * Hook injected by the UI so `spawn_agents` can launch sub-agents without
 * agentic.ts importing the swarm runner (which itself imports this module).
 */
export interface SwarmContext {
  run: (args: Record<string, unknown>) => Promise<ToolResult>;
}

/**
 * A scoped transport for `computer_*` commands. The host desktop uses the
 * default uinput/screen bridge; an isolated child agent passes a virtual
 * desktop here so its mouse and screenshots never touch the user's screen.
 */
export interface ToolDesktop {
  invoke: <T = unknown>(command: string, args?: Record<string, unknown>) => Promise<T>;
}

export interface AgenticActivity {
  id: string;
  /** Index of the assistant message this tool activity belongs to. */
  messageIndex?: number;
  /** Known tool name or a dynamic `mcp_<server>_<tool>` name. */
  tool: string;
  args: Record<string, unknown>;
  status: "pending" | "running" | "approved" | "denied" | "done" | "error";
  startedAt?: number;
  durationMs?: number;
  output?: string;
  error?: string;
  /** Structured tool payload (e.g. FsEntry[] from list_dir) for rich UI. */
  data?: unknown;
  /** Line diff (old → new) attached after a successful file mutation. */
  diff?: Array<{ type: "add" | "del" | "ctx"; text: string }>;
}

export interface FsEntry {
  name: string;
  path: string;
  is_dir: boolean;
  size: number | null;
  modified: number | null;
}

/** Tools that mutate state outside the chat and need user approval. */
const DESTRUCTIVE: ToolName[] = [
  "write_file",
  "append_file",
  "replace_in_file",
  "edit_file_lines",
  "delete_file",
  "delete_dir",
  "create_dir",
  "rename",
  "copy_file",
  "run_command",
  "computer_click",
  "computer_drag",
  "computer_click_element",
  "computer_close_app",
  "computer_sequence",
  "computer_scroll",
  "computer_type",
  "computer_key",
  "computer_open_app",
  "spawn_agents",
  "http_request",
  "git_commit",
  "gmail_send",
  "spotify_playback",
  "spotify_queue",
  "github_create_issue",
  "higgsfield_generate_image",
  "higgsfield_generate_video",
  "media_trim",
  "media_convert",
  "media_editor_apply",
  "media_frame",
  "media_generate",
  "media_ai_edit",
];

export function isDestructive(name: string): boolean {
  return (DESTRUCTIVE as string[]).includes(name);
}

const FILE_READ_TOOLS = new Set([
  "read_file",
  "read_file_range",
  "list_dir",
  "search_files",
  "file_info",
  "get_open_files",
  "read_active_file",
  "git_status",
  "git_diff",
  "env_info",
  "analyze_project_structure",
]);
const FILE_WRITE_TOOLS = new Set([
  "write_file",
  "append_file",
  "replace_in_file",
  "edit_file_lines",
  "delete_file",
  "delete_dir",
  "create_dir",
  "rename",
  "copy_file",
  "git_commit",
]);
const DESKTOP_TOOLS = new Set([
  "computer_info",
  "computer_screenshot",
  "computer_move",
  "computer_click",
  "computer_drag",
  "computer_ui_tree",
  "computer_click_element",
  "computer_close_app",
  "computer_sequence",
  "computer_scroll",
  "computer_type",
  "computer_key",
  "computer_open_app",
  "desktop_show_viewer",
]);
const NETWORK_TOOLS = new Set(["web_search", "web_fetch", "http_request"]);
const MEDIA_TOOLS = new Set([
  "media_probe",
  "media_frame",
  "media_trim",
  "media_convert",
  "media_editor_open",
  "media_editor_snapshot",
  "media_editor_apply",
  "media_ai_edit",
  "media_generate",
]);

/**
 * Group a tool for the per-category permission matrix. `"other"` covers
 * harmless UI tools (ask_user, open_browser_preview) that are always allowed.
 */
export function toolCategory(name: string): ToolCategoryId | "other" {
  if (name.startsWith("mcp_")) return "mcp";
  if (
    name.startsWith("gmail_") ||
    name.startsWith("spotify_") ||
    name.startsWith("github_") ||
    name.startsWith("higgsfield_")
  ) {
    return "integrations";
  }
  if (FILE_READ_TOOLS.has(name)) return "files-read";
  if (FILE_WRITE_TOOLS.has(name)) return "files-write";
  if (DESKTOP_TOOLS.has(name)) return "desktop";
  if (NETWORK_TOOLS.has(name)) return "network";
  if (MEDIA_TOOLS.has(name)) return "media";
  if (name === "run_command") return "shell";
  if (name === "spawn_agents") return "swarm";
  return "other";
}

const TOOL_NAME_SET = new Set<string>([
  "read_file",
  "read_file_range",
  "write_file",
  "append_file",
  "replace_in_file",
  "edit_file_lines",
  "delete_file",
  "delete_dir",
  "create_dir",
  "list_dir",
  "search_files",
  "rename",
  "copy_file",
  "file_info",
  "run_command",
  "computer_info",
  "computer_screenshot",
  "computer_move",
  "computer_click",
  "computer_drag",
  "computer_ui_tree",
  "computer_click_element",
  "computer_close_app",
  "computer_sequence",
  "computer_scroll",
  "computer_type",
  "computer_key",
  "computer_open_app",
  "spawn_agents",
  "git_status",
  "git_diff",
  "git_commit",
  "get_open_files",
  "read_active_file",
  "ask_user",
  "open_browser_preview",
  "web_search",
  "web_fetch",
  "http_request",
  "env_info",
  "analyze_project_structure",
  "gmail_search",
  "gmail_read",
  "gmail_send",
  "spotify_search",
  "spotify_now_playing",
  "spotify_playback",
  "spotify_queue",
  "github_repos",
  "github_issues",
  "github_create_issue",
  "higgsfield_generate_image",
  "higgsfield_generate_video",
  "higgsfield_job_status",
  "media_probe",
  "media_frame",
  "media_trim",
  "media_convert",
  "media_editor_open",
  "media_editor_snapshot",
  "media_editor_apply",
  "media_ai_edit",
  "media_generate",
  "desktop_show_viewer",
]);

export function isToolName(name: string): name is ToolName {
  return TOOL_NAME_SET.has(name);
}

/** Resolve a model-supplied path against the open workspace root. */
export function resolveFsPath(input: string, workspaceRoot?: string | null): string {
  const p = String(input ?? "").trim();
  if (!p) return p;
  if (/^[a-zA-Z]:[\\/]/.test(p) || p.startsWith("/") || p.startsWith("\\\\")) return p;
  if (!workspaceRoot) return p;
  const root = workspaceRoot.replace(/[\\/]+$/, "");
  const useWin = /\\/.test(root) || /^[a-zA-Z]:/.test(root);
  const sep = useWin ? "\\" : "/";
  const rel = p.replace(/^[\\/]+/, "").replace(/[\\/]+/g, sep);
  return `${root}${sep}${rel}`;
}

/** A JSON-schema node. Only the fields we actually emit are modelled; the
 *  providers receive this object verbatim, so nested arrays/objects are fine. */
interface JsonSchemaNode {
  type: string;
  description?: string;
  properties?: Record<string, JsonSchemaNode>;
  required?: string[];
  items?: JsonSchemaNode;
  enum?: string[];
}

interface JsonSchema {
  type: "object";
  properties: Record<string, JsonSchemaNode>;
  required: string[];
}

const pathProp = { type: "string", description: "File or folder path. Absolute, or relative to the workspace root." };

export const TOOL_JSON_SCHEMAS: Record<ToolName, { description: string; parameters: JsonSchema }> = {
  get_open_files: {
    description:
      "List the files currently open in the editor tabs and which one is active/focused.",
    parameters: { type: "object", properties: {}, required: [] },
  },
  open_browser_preview: {
    description:
      "Open a website or running local development server in Struct's in-app browser tab. Use after starting a dev server when the user asks to preview the site.",
    parameters: {
      type: "object",
      properties: {
        url: { type: "string", description: "Absolute HTTP or HTTPS URL, such as http://localhost:3000." },
      },
      required: ["url"],
    },
  },
  read_active_file: {
    description:
      "Read the current contents of the file that is active (focused) in the editor.",
    parameters: { type: "object", properties: {}, required: [] },
  },
  read_file: {
    description: "Read the full contents of a text file.",
    parameters: { type: "object", properties: { path: pathProp }, required: ["path"] },
  },
  read_file_range: {
    description: "Read a line range from a text file. end_line=0 means until EOF.",
    parameters: {
      type: "object",
      properties: {
        path: pathProp,
        start_line: { type: "integer", description: "1-based start line." },
        end_line: { type: "integer", description: "1-based end line, or 0 for EOF." },
      },
      required: ["path"],
    },
  },
  write_file: {
    description: "Create or overwrite a file (creates parent folders).",
    parameters: {
      type: "object",
      properties: {
        path: pathProp,
        content: { type: "string", description: "Full file contents to write." },
      },
      required: ["path", "content"],
    },
  },
  append_file: {
    description: "Append text to a file, creating it if missing.",
    parameters: {
      type: "object",
      properties: {
        path: pathProp,
        content: { type: "string", description: "Text to append." },
      },
      required: ["path", "content"],
    },
  },
  replace_in_file: {
    description:
      "Replace exact occurrence(s) of search with replace. Replaces the first occurrence, or every occurrence when all=true.",
    parameters: {
      type: "object",
      properties: {
        path: pathProp,
        search: { type: "string", description: "Exact text to find." },
        replace: { type: "string", description: "Replacement text." },
        all: {
          type: "boolean",
          description: "Replace every occurrence instead of just the first (default false).",
        },
      },
      required: ["path", "search", "replace"],
    },
  },
  delete_file: {
    description: "Permanently delete a file.",
    parameters: { type: "object", properties: { path: pathProp }, required: ["path"] },
  },
  delete_dir: {
    description: "Recursively delete a folder.",
    parameters: { type: "object", properties: { path: pathProp }, required: ["path"] },
  },
  create_dir: {
    description: "Create a folder (and parents).",
    parameters: { type: "object", properties: { path: pathProp }, required: ["path"] },
  },
  list_dir: {
    description: "List files and folders in a directory.",
    parameters: { type: "object", properties: { path: pathProp }, required: ["path"] },
  },
  search_files: {
    description: "Recursively search for pattern in file paths, or file contents when content=true.",
    parameters: {
      type: "object",
      properties: {
        path: pathProp,
        pattern: { type: "string", description: "Case-insensitive substring to match." },
        content: { type: "boolean", description: "Search file contents instead of paths." },
      },
      required: ["path", "pattern"],
    },
  },
  rename: {
    description: "Rename or move a file or folder.",
    parameters: {
      type: "object",
      properties: {
        path: pathProp,
        new_path: { type: "string", description: "Destination path." },
      },
      required: ["path", "new_path"],
    },
  },
  copy_file: {
    description: "Copy a file to a new location (creates parent folders).",
    parameters: {
      type: "object",
      properties: {
        path: pathProp,
        new_path: { type: "string", description: "Destination path." },
      },
      required: ["path", "new_path"],
    },
  },
  file_info: {
    description: "Get a file's or folder's size, type and last-modified time.",
    parameters: { type: "object", properties: { path: pathProp }, required: ["path"] },
  },
  edit_file_lines: {
    description:
      "Replace an inclusive line range with new content. end_line=0 means from start_line to EOF.",
    parameters: {
      type: "object",
      properties: {
        path: pathProp,
        start_line: { type: "integer", description: "1-based start line." },
        end_line: { type: "integer", description: "1-based end line, or 0 for EOF." },
        content: { type: "string", description: "Replacement content for the range." },
      },
      required: ["path", "start_line", "content"],
    },
  },
  git_status: {
    description: "Show the git branch and changed files of the open workspace.",
    parameters: { type: "object", properties: {}, required: [] },
  },
  git_diff: {
    description: "Show the current (or staged, staged=true) git diff of the workspace.",
    parameters: {
      type: "object",
      properties: {
        staged: { type: "boolean", description: "Show staged changes instead (default false)." },
      },
      required: [],
    },
  },
  git_commit: {
    description: "Stage ALL workspace changes (git add -A) and commit with the given message.",
    parameters: {
      type: "object",
      properties: {
        message: { type: "string", description: "The commit message." },
      },
      required: ["message"],
    },
  },
  http_request: {
    description:
      "Perform an arbitrary HTTP request to any API (REST, JSON…). Requires approval. Never use for plain web page reading — use web_fetch.",
    parameters: {
      type: "object",
      properties: {
        url: { type: "string", description: "Absolute http(s) URL." },
        method: { type: "string", description: "HTTP method (default GET)." },
        headers: {
          type: "string",
          description: "Request headers, one per line, 'Name: Value' format.",
        },
        body: { type: "string", description: "Request body (e.g. JSON payload) for POST/PUT." },
      },
      required: ["url"],
    },
  },
  env_info: {
    description: "Report the environment: OS/platform, locale, current local time, workspace root.",
    parameters: { type: "object", properties: {}, required: [] },
  },
  run_command: {
    description:
      "Run a shell command (builds, tests, git, package managers…) and capture stdout/stderr.",
    parameters: {
      type: "object",
      properties: {
        command: { type: "string", description: "The shell command to run." },
        cwd: { type: "string", description: "Working directory. Defaults to the workspace root." },
        timeout_secs: { type: "integer", description: "Timeout in seconds (1-900, default 120). Use a long timeout for builds, installs and test suites." },
        background: { type: "boolean", description: "Start a long-running process such as a website development server without waiting for it to exit. Returns after the server reports ready or a short startup wait." },
      },
      required: ["command"],
    },
  },
  computer_info: {
    description:
      "Describe the desktop: screen size and origin, every display, the current pointer position, and which computer-control capabilities are available. Call this once before clicking so you know the coordinate space.",
    parameters: { type: "object", properties: {}, required: [] },
  },
  computer_screenshot: {
    description:
      "Capture the screen (or one display) and return the image plus a saved file path. The image may be downscaled and comes with a red grid labelled in REAL screen coordinates, a cyan marker at the current pointer, and an explicit image→screen coordinate mapping in the result text. Use it to see what is on screen before deciding where to click. Screenshots include the Struct window, so minimize/switch away first when working in another app.",
    parameters: {
      type: "object",
      properties: {
        display: { type: "integer", description: "Display index from computer_info (default: primary)." },
        path: { type: "string", description: "Optional file path to save the image to." },
        max_width: { type: "integer", description: "Maximum image width in pixels (default 1400)." },
        format: { type: "string", enum: ["jpeg", "png"], description: "Image format (default jpeg)." },
      },
      required: [],
    },
  },
  computer_move: {
    description:
      "Move the real mouse pointer to absolute screen coordinates (real screen pixels — read them off the screenshot's grid labels or apply its mapping; never use raw image pixels). This only moves the pointer; it does not click. Move first, screenshot to verify the pointer marker is on target, then click.",
    parameters: {
      type: "object",
      properties: {
        x: { type: "integer", description: "Absolute screen X coordinate." },
        y: { type: "integer", description: "Absolute screen Y coordinate." },
      },
      required: ["x", "y"],
    },
  },
  computer_click: {
    description:
      "Click the real mouse at absolute screen coordinates, or — preferred after a verified computer_move — with x/y omitted to click exactly where the pointer already is. Clicking can change or delete things in other apps, so it asks for approval. Always screenshot afterwards to verify the effect.",
    parameters: {
      type: "object",
      properties: {
        x: { type: "integer", description: "Optional absolute X; omit to click where the pointer is." },
        y: { type: "integer", description: "Optional absolute Y; omit to click where the pointer is." },
        button: { type: "string", enum: ["left", "right", "middle"], description: "Mouse button (default left)." },
        count: { type: "integer", description: "Click count 1-3 (default 1; 2 = double-click)." },
      },
      required: [],
    },
  },
  computer_drag: {
    description:
      "Press the real mouse at (x1,y1), drag to (x2,y2) and release. Useful for sliders, selecting text, moving windows and drag-and-drop. Asks for approval. Screenshot afterwards to verify the result.",
    parameters: {
      type: "object",
      properties: {
        x1: { type: "integer", description: "Start X." },
        y1: { type: "integer", description: "Start Y." },
        x2: { type: "integer", description: "End X." },
        y2: { type: "integer", description: "End Y." },
        button: { type: "string", enum: ["left", "right", "middle"], description: "Mouse button (default left)." },
      },
      required: ["x1", "y1", "x2", "y2"],
    },
  },
  computer_ui_tree: {
    description:
      "Read the OS accessibility tree (AT-SPI on Linux) for the open apps: roles, names and screen bounds. Use it to find a control exactly, then computer_click_element. Falls back to screenshots when an app exposes nothing.",
    parameters: {
      type: "object",
      properties: {
        maxDepth: { type: "integer", description: "Tree depth (default 6)." },
        maxElements: { type: "integer", description: "Max elements per app (default 120)." },
      },
      required: [],
    },
  },
  computer_click_element: {
    description:
      "Click an element by its accessibility role and/or name (e.g. role \"push button\", name \"Send\"). More reliable than coordinates. Asks for approval; screenshot afterwards to verify.",
    parameters: {
      type: "object",
      properties: {
        role: { type: "string", description: "AT-SPI role, e.g. push button, entry, menu item." },
        name: { type: "string", description: "Visible name/label to match (case-insensitive substring)." },
      },
      required: [],
    },
  },
  computer_close_app: {
    description:
      "Close another application's window by name (e.g. \"chrome\"). Uses the window manager's close action on the matching window, and refuses to close Struct itself. Asks for approval.",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "Window or app title to match (case-insensitive substring)." },
      },
      required: ["name"],
    },
  },
  computer_sequence: {
    description:
      "Run a short sequence of pointer/keyboard actions in order: move, click, drag, scroll, type, key, wait. One approval for the whole multi-step UI action.",
    parameters: {
      type: "object",
      properties: {
        actions: {
          type: "array",
          description: "1-24 actions, executed in order.",
          items: {
            type: "object",
            properties: {
              type: { type: "string", enum: ["move", "click", "drag", "scroll", "type", "key", "wait"] },
              x: { type: "integer" },
              y: { type: "integer" },
              x1: { type: "integer" },
              y1: { type: "integer" },
              x2: { type: "integer" },
              y2: { type: "integer" },
              text: { type: "string" },
              key: { type: "string" },
              button: { type: "string" },
              dy: { type: "integer" },
              dx: { type: "integer" },
              ms: { type: "integer" },
            },
            required: ["type"],
          },
        },
      },
      required: ["actions"],
    },
  },
  computer_scroll: {
    description:
      "Scroll the mouse wheel (optionally moving to x/y first). Positive dy scrolls up, negative dy scrolls down; dx scrolls horizontally.",
    parameters: {
      type: "object",
      properties: {
        dy: { type: "integer", description: "Vertical wheel steps (positive = up)." },
        dx: { type: "integer", description: "Horizontal wheel steps." },
        x: { type: "integer", description: "Optional absolute X to move to first." },
        y: { type: "integer", description: "Optional absolute Y to move to first." },
      },
      required: [],
    },
  },
  computer_type: {
    description:
      "Type text with the real keyboard into whatever window has focus. Uses a US keyboard layout; non-ASCII characters are skipped and reported. Click the target field first.",
    parameters: {
      type: "object",
      properties: { text: { type: "string", description: "Text to type (ASCII)." } },
      required: ["text"],
    },
  },
  computer_key: {
    description:
      "Press a key or key combination in the focused window, e.g. \"enter\", \"tab\", \"ctrl+s\", \"alt+F4\", \"super\", \"ctrl+shift+t\".",
    parameters: {
      type: "object",
      properties: { key: { type: "string", description: "Key or combo, joined with '+'." } },
      required: ["key"],
    },
  },
  computer_open_app: {
    description:
      "Launch a desktop application, URI or file with the operating system. Pass the command name (e.g. \"blender\", \"gnome-calculator\") and optional arguments. Use this instead of run_command for GUI apps so it opens in the user's session and does not block.",
    parameters: {
      type: "object",
      properties: {
        app: { type: "string", description: "Application command, absolute path, or http(s)/file URI." },
        args: { type: "array", items: { type: "string" }, description: "Optional command-line arguments." },
      },
      required: ["app"],
    },
  },
  spawn_agents: {
    description:
      "Run several independent sub-agents in parallel. Each gets its own context window and tool loop, works on one task, and reports back; the orchestrator then merges the reports. Use it for decomposable work (research N topics, review N files, explore N folders) or to get independent second opinions. Sub-agents share this workspace. Approving this call lets them run without a separate per-action prompt.",
    parameters: {
      type: "object",
      properties: {
        agents: {
          type: "array",
          description:
            "Sub-agents to run (1-8). Give each a distinct, self-contained task.",
          items: {
            type: "object",
            properties: {
              role: {
                type: "string",
                description: "Short role label, e.g. researcher, reviewer, frontend.",
              },
              task: {
                type: "string",
                description:
                  "Exactly what this sub-agent must accomplish and what to report back.",
              },
              tools: {
                type: "array",
                items: { type: "string" },
                description:
                  "Optional allowlist of tool names. Omit to let the sub-agent use every built-in tool.",
              },
            },
            required: ["task"],
          },
        },
        desktop: {
          type: "string",
          enum: ["shared", "none", "virtual"],
          description:
            'Desktop access for the sub-agents. "shared" (default) lets them use the real pointer/keyboard one agent at a time; "none" blocks computer_* tools; "virtual" gives each agent its own isolated screen and pointer (Linux/Xvfb), so they can drive apps simultaneously without touching the real desktop.',
        },
        max_rounds: {
          type: "integer",
          description: "Maximum tool rounds per sub-agent (default 14).",
        },
      },
      required: ["agents"],
    },
  },
  web_search: {
    description: "Search the web for real-time information, documentation, or latest library versions.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "The search query." },
      },
      required: ["query"],
    },
  },
  web_fetch: {
    description: "Fetch and extract text content from a specific web page URL.",
    parameters: {
      type: "object",
      properties: {
        url: { type: "string", description: "The URL to fetch." },
      },
      required: ["url"],
    },
  },
  analyze_project_structure: {
    description: "Perform a deep analysis of the workspace structure to map architecture and dependencies.",
    parameters: { type: "object", properties: {}, required: [] },
  },
  gmail_search: {
    description:
      "Search the connected Gmail account (Gmail query syntax, e.g. 'from:boss newer_than:7d' or 'in:inbox'). Returns message ids, senders, subjects and snippets. Requires Gmail connected in the PlugIns panel.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Gmail search query. Empty defaults to recent inbox mail." },
        max_results: { type: "integer", description: "How many messages to return (1-25, default 10)." },
      },
      required: [],
    },
  },
  gmail_read: {
    description:
      "Read the full body of one Gmail message by id. Get the id from gmail_search first — never guess ids.",
    parameters: {
      type: "object",
      properties: {
        id: { type: "string", description: "Gmail message id from gmail_search." },
      },
      required: ["id"],
    },
  },
  gmail_send: {
    description:
      "Send an email from the connected Gmail account to one recipient. The sender is always the connected account. Requires Gmail connected in the PlugIns panel.",
    parameters: {
      type: "object",
      properties: {
        to: { type: "string", description: "Recipient email address." },
        subject: { type: "string", description: "Email subject." },
        body: { type: "string", description: "Plain-text email body." },
      },
      required: ["to", "body"],
    },
  },
  spotify_search: {
    description:
      "Search Spotify for tracks by title/artist. Returns track names, artists and Spotify URIs. Use the URIs with spotify_playback or spotify_queue. Requires Spotify connected in the PlugIns panel.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Track search, e.g. 'Bohemian Rhapsody Queen'." },
        limit: { type: "integer", description: "How many tracks to return (1-20, default 5)." },
      },
      required: ["query"],
    },
  },
  spotify_now_playing: {
    description:
      "Get the track currently playing on the connected Spotify account (plus device name, play/pause state and progress). Returns 'nothing playing' when idle.",
    parameters: { type: "object", properties: {}, required: [] },
  },
  spotify_playback: {
    description:
      "Control the connected Spotify player: play (optionally specific tracks by URI), pause, next, previous, or set volume (0-100). Requires a Premium account and an active Spotify device. Asks for approval.",
    parameters: {
      type: "object",
      properties: {
        action: {
          type: "string",
          description: "One of: play, pause, next, previous, volume.",
        },
        uris: {
          type: "string",
          description:
            "Optional. Comma-separated Spotify track URIs (from spotify_search) to play — only for action=play.",
        },
        volume_percent: {
          type: "integer",
          description: "Volume 0-100 — only for action=volume.",
        },
      },
      required: ["action"],
    },
  },
  spotify_queue: {
    description:
      "Add one track to the Spotify play queue by URI (get the URI from spotify_search). Requires Premium + an active device. Asks for approval.",
    parameters: {
      type: "object",
      properties: {
        uri: { type: "string", description: "Spotify track URI, e.g. spotify:track:4uLU6hMCjMI75M1A2tKUQC." },
      },
      required: ["uri"],
    },
  },
  github_repos: {
    description: "List repositories available to the connected GitHub account. Requires GitHub connected in Plugins.",
    parameters: { type: "object", properties: {}, required: [] },
  },
  github_issues: {
    description: "List issues for a GitHub repository. Provide owner and repo (for example, microsoft/react).",
    parameters: { type: "object", properties: { owner: { type: "string", description: "Repository owner." }, repo: { type: "string", description: "Repository name." }, state: { type: "string", description: "open, closed, or all (default open)." } }, required: ["owner", "repo"] },
  },
  github_create_issue: {
    description: "Create a GitHub issue in a repository. Requires GitHub connected with issues write permission. Asks for approval.",
    parameters: { type: "object", properties: { owner: { type: "string", description: "Repository owner." }, repo: { type: "string", description: "Repository name." }, title: { type: "string", description: "Issue title." }, body: { type: "string", description: "Issue description." } }, required: ["owner", "repo", "title"] },
  },
  higgsfield_generate_image: {
    description:
      "Generate an image with Higgsfield (Soul model) and save it into the workspace. Requires Higgsfield connected in the PlugIns panel with a funded API balance. Each generation costs money (per-image billing) and asks for approval. Returns the saved file path and shows you the image.",
    parameters: {
      type: "object",
      properties: {
        prompt: { type: "string", description: "What the image should show." },
        aspect_ratio: { type: "string", enum: ["1:1", "4:3", "3:4", "3:2", "2:3", "5:4", "4:5", "16:9", "9:16", "21:9"], description: "Image aspect ratio (default 4:3)." },
        resolution: { type: "string", enum: ["2K", "4K"], description: "Output resolution (default 2K)." },
        num_images: { type: "integer", description: "How many images (1-4, default 1)." },
        wait_secs: { type: "integer", description: "Seconds to wait for completion before returning a still-running request_id (default 180)." },
      },
      required: ["prompt"],
    },
  },
  higgsfield_generate_video: {
    description:
      "Generate a video with Higgsfield (Kling 2.5 Turbo) and save it into the workspace. Requires Higgsfield connected in the PlugIns panel with a funded API balance. Billed per second of video and asks for approval. Default text-to-video; pass image_url for image-to-video (animate a still image). Returns the saved .mp4 path when done, or a request_id you can poll with higgsfield_job_status.",
    parameters: {
      type: "object",
      properties: {
        prompt: { type: "string", description: "Motion/scene description for the video." },
        image_url: { type: "string", description: "Public http(s) URL of a still image to animate (image-to-video). Omit for text-to-video." },
        model: { type: "string", enum: ["kling-pro-t2v", "kling-pro-i2v", "kling-std-i2v"], description: "Kling variant (default kling-pro-t2v, or kling-pro-i2v when image_url is given)." },
        duration: { type: "integer", description: "Clip length in seconds: 5 or 10 (default 5)." },
        negative_prompt: { type: "string", description: "What to avoid in the video." },
        wait_secs: { type: "integer", description: "Seconds to wait for completion before returning a still-running request_id (default 300)." },
      },
      required: ["prompt"],
    },
  },
  higgsfield_job_status: {
    description:
      "Check a Higgsfield generation request_id: poll once, and if it has completed, download the result into the workspace and return the saved path. Use after higgsfield_generate_* returns a still-running request_id.",
    parameters: {
      type: "object",
      properties: {
        request_id: { type: "string", description: "The request_id returned by a generate tool." },
        wait_secs: { type: "integer", description: "Optionally wait/poll this many seconds for completion before returning (default 0 = single check)." },
      },
      required: ["request_id"],
    },
  },
  media_probe: {
    description:
      "Inspect a local media file with ffprobe: duration, resolution, fps, codecs, size. Use before trimming/converting so you know the timeline. Read-only.",
    parameters: {
      type: "object",
      properties: { path: { type: "string", description: "Path to the audio/video/image file." } },
      required: ["path"],
    },
  },
  media_frame: {
    description:
      "Extract a single still frame (JPEG) from a video at a timestamp and return it as an image you can see. Use to inspect video content without playing it. Saves the frame next to the video unless out is given.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Path to the video file." },
        at_secs: { type: "number", description: "Timestamp in seconds to grab the frame at (default 1)." },
        out: { type: "string", description: "Optional output JPEG path." },
      },
      required: ["path"],
    },
  },
  media_trim: {
    description:
      "Trim/cut a section of a local video (or audio) file with ffmpeg and save it as a new file. Asks for approval. Default output is <name>.trimmed.mp4 next to the input.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Path to the input media file." },
        start_secs: { type: "number", description: "Start timestamp in seconds (default 0)." },
        duration_secs: { type: "number", description: "Length of the clip in seconds. Omit to go to the end." },
        out: { type: "string", description: "Optional output path." },
      },
      required: ["path"],
    },
  },
  media_convert: {
    description:
      "Convert/resize a local media file with ffmpeg: to GIF, WebM, MP4, or extract audio as MP3; optionally scale width. Asks for approval.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Path to the input media file." },
        format: { type: "string", enum: ["gif", "mp4", "webm", "mp3"], description: "Target format." },
        width: { type: "integer", description: "Optional output width in pixels (height auto, aspect preserved)." },
        out: { type: "string", description: "Optional output path." },
      },
      required: ["path", "format"],
    },
  },
  media_editor_open: {
    description:
      "Open an image or video file in Struct's in-app Media Editor (the Media tab) so the user — and you — can edit it there: canvas adjustments/crop/brush/text for images, filmstrip scrub + trim for videos. Returns the opened state and a snapshot image. After opening, use media_editor_snapshot to see it and media_editor_apply to edit.",
    parameters: {
      type: "object",
      properties: { path: { type: "string", description: "Path to an image or video file." } },
      required: ["path"],
    },
  },
  media_editor_snapshot: {
    description:
      "See what is currently open in the Media Editor and what edits it already has (the user may have edited by hand). Returns the full editor state as JSON plus a rendered snapshot image (canvas or current video frame) for vision models. Call this before editing, and again after every media_editor_apply to verify your edit landed correctly.",
    parameters: { type: "object", properties: {}, required: [] },
  },
  media_editor_apply: {
    description:
      "Apply edits to whatever is open in the Media Editor, then return the new state with a fresh snapshot image so you can verify. Image: adjustments {brightness,contrast,saturation (0-300, 100=neutral), blur (px), grayscale (0-100)} or flat fields of the same names, rotation (0/90/180/270), flip_h/flip_v, crop {x,y,width,height} as 0..1 fractions of the image (or null to clear), resize_width (export px), add_text {text,x,y,size,color} and add_stroke {color,size,points:[{x,y}]} with 0..1 fraction coordinates, clear_strokes/clear_texts, reset, undo. Video: trim_start_secs, trim_end_secs, seek_secs. export_file:true writes the result to a NEW file (<name>.edited… / <name>.trimmed.mp4) without overwriting the source. Image: vignette (0-100 edge darkening), sepia/invert adjustments, brush opacity via add_stroke.opacity. Video: adjustments are baked into exports; loop, volume (0..1), and extract_frame (saves a JPEG of the playhead frame next to the video).",
    parameters: {
      type: "object",
      properties: {
        adjustments: { type: "object", description: "Image adjustments: brightness/contrast/saturation 0-300 (100 neutral), blur px, grayscale 0-100." },
        brightness: { type: "number", description: "Flat shortcut for adjustments.brightness." },
        contrast: { type: "number", description: "Flat shortcut for adjustments.contrast." },
        saturation: { type: "number", description: "Flat shortcut for adjustments.saturation." },
        blur: { type: "number", description: "Flat shortcut for adjustments.blur (px)." },
        grayscale: { type: "number", description: "Flat shortcut for adjustments.grayscale (0-100)." },
        hue: { type: "number", description: "Flat shortcut for adjustments.hue (-180..180 degrees)." },
        sepia: { type: "number", description: "Flat shortcut for adjustments.sepia (0-100)." },
        invert: { type: "number", description: "Flat shortcut for adjustments.invert (0-100)." },
        vignette: { type: "number", description: "Image vignette 0-100 (edge darkening)." },
        exposure: { type: "number", description: "Image exposure in stops (-3..3, 0 neutral)." },
        temperature: { type: "number", description: "Image white balance -100..100 (positive warmer/orange, negative cooler/blue)." },
        tint: { type: "number", description: "Image tint -100..100 (positive magenta, negative green)." },
        sharpen: { type: "number", description: "Unsharp-mask amount 0..5 (0 = off)." },
        border_width: { type: "number", description: "Border width as a fraction of image width 0..0.25." },
        border_color: { type: "string", description: "Border color #rrggbb." },
        corner_radius: { type: "number", description: "Rounded corner radius 0..0.5 (fraction of the shorter side)." },
        add_shape: { type: "object", description: "{type: rect|ellipse|line|arrow, color, size (fraction of width), filled?, x1,y1,x2,y2 (0..1)}." },
        add_redaction: { type: "object", description: "{x,y,width,height (0..1), block? (mosaic px)} — irreversible-looking pixelation for hiding content." },
        delete_text_index: { type: "integer", description: "Remove the text overlay at this index (0-based)." },
        delete_shape_index: { type: "integer", description: "Remove the shape at this index." },
        clear_shapes: { type: "boolean" },
        clear_redactions: { type: "boolean" },
        fade_in_secs: { type: "number", description: "Video: fade-in seconds on export." },
        fade_out_secs: { type: "number", description: "Video: fade-out seconds on export." },
        reverse: { type: "boolean", description: "Video: reverse the trimmed range on export." },
        export_height: { type: "integer", description: "Video: export height cap in px (null = source)." },
        export_crf: { type: "integer", description: "Video: x264 CRF quality 0..51 (lower = better, default 20)." },
        mute_audio: { type: "boolean", description: "Video: drop audio from exports." },
        video_crop: { type: "object", description: "Video crop {x,y,width,height} as 0..1 fractions of the frame (null clears)." },
        denoise: { type: "boolean", description: "Video: spatial denoise (hqdn3d) on export." },
        deinterlace: { type: "boolean", description: "Video: deinterlace (yadif) on export." },
        stabilize: { type: "boolean", description: "Video: deshake stabilization on export." },
        normalize_audio: { type: "boolean", description: "Video: loudness-normalize audio on export." },
        audio_volume_db: { type: "number", description: "Video: extra audio gain in dB (-20..20)." },
        loop_count: { type: "integer", description: "Video: repeat the trimmed range N times (1..5)." },
        boomerang: { type: "boolean", description: "Video: append the reversed clip (forward + backward) on export." },
        export_storyboard: { type: "boolean", description: "Video: export a 5x4 contact-sheet JPEG of the trimmed range (reported as exportedPath)." },
        loop: { type: "boolean", description: "Video: loop playback on/off." },
        volume: { type: "number", description: "Video: volume 0..1." },
        offset: { type: "object", description: "View pan offset in px {x, y} (where the media sits in its stage; dragging in the UI updates this). Double-clicking the media re-centers." },
        extract_frame: { type: "boolean", description: "Video: save the playhead frame as JPEG next to the video; reported as exportedPath." },
        export_speed: { type: "number", description: "Video: export speed multiplier 0.5-2 (baked into export_file)." },
        caption_text: { type: "string", description: "Video: caption text burned into exports (with caption_enabled)." },
        caption_enabled: { type: "boolean", description: "Video: enable the burned-in caption on export." },
        rotation: { type: "number", description: "Rotation in degrees (snapped to 0/90/180/270)." },
        flip_h: { type: "boolean", description: "Mirror horizontally." },
        flip_v: { type: "boolean", description: "Mirror vertically." },
        crop: { type: "object", description: "{x,y,width,height} as 0..1 fractions of the image, or null to clear crop." },
        resize_width: { type: "integer", description: "Export width in px (omit/null = source width)." },
        add_text: { type: "object", description: "{text, x, y (0..1 fractions), size (fraction of width), color}." },
        add_stroke: { type: "object", description: "{color, size (fraction of width), points: [{x,y}...] 0..1 fractions}." },
        clear_strokes: { type: "boolean" },
        clear_texts: { type: "boolean" },
        reset: { type: "boolean", description: "Reset all edits to the source." },
        undo: { type: "boolean", description: "Undo the last editor change." },
        trim_start_secs: { type: "number", description: "Video trim start." },
        trim_end_secs: { type: "number", description: "Video trim end." },
        seek_secs: { type: "number", description: "Video playhead position (returns that frame)." },
        export_file: { type: "boolean", description: "Also write the edited result to a new file next to the source." },
      },
      required: [],
    },
  },
  media_ai_edit: {
    description:
      "Generative edit of the image open in the Media Editor using a cloud image model (background removal, object erase, inpainting, upscale, restyle…). The result is saved as a NEW file and opened in the editor; the original is untouched. Needs the user to have selected a Google (Gemini image), OpenRouter or OpenAI model with an API key. Costs money per call, so only use it when the user asked for something the local tools cannot do.",
    parameters: {
      type: "object",
      properties: {
        prompt: { type: "string", description: "What to change, e.g. 'remove the background', 'erase the person on the left', 'upscale 2x and sharpen'." },
        model: { type: "string", description: "Optional image model override (e.g. gemini-2.5-flash-image)." },
      },
      required: ["prompt"],
    },
  },
  media_generate: {
    description:
      "Generate an image or video from a text prompt using whichever backend is connected: OpenAI image models (gpt-image-1) or Sora for video, Google Gemini image models, OpenRouter image-output models, or Higgsfield (Kling video / Soul image). The result is saved and opened in the Media Editor for further editing. Costs money per generation, so only use it when the user explicitly asked to create media.",
    parameters: {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["image", "video"], description: "What to generate." },
        prompt: { type: "string", description: "Description of the image/video." },
        model: { type: "string", description: "Optional model override (e.g. gpt-image-1, gemini-2.5-flash-image, kling-pro-i2v, sora-2)." },
        image_url: { type: "string", description: "Video only: public http(s) image URL to animate (image-to-video)." },
        duration: { type: "integer", description: "Video only: desired length in seconds (4-10 depending on backend)." },
      },
      required: ["kind", "prompt"],
    },
  },
  desktop_show_viewer: {
    description:
      "Open (or focus) the live virtual-desktop viewer window so the user can watch the agents' isolated desktops. The viewer does NOT open automatically when a virtual desktop starts — call this when the user asked to watch/sees the work, or when you are about to drive GUI apps and the user plausibly wants to follow along. With display (e.g. ':90'), focuses that desktop's tab.",
    parameters: {
      type: "object",
      properties: {
        display: { type: "string", description: "Optional virtual display id to focus, e.g. ':90'." },
      },
      required: [],
    },
  },
  ask_user: {
    description:
      "Ask the user a clarifying question and wait for their answer. Use this instead of guessing when you need a decision, a missing detail, or confirmation before something hard to undo. Offer a few concrete options when possible; the user can also type their own answer.",
    parameters: {
      type: "object",
      properties: {
        question: {
          type: "string",
          description: "The question to ask, in one or two sentences.",
        },
        header: {
          type: "string",
          description:
            "Short category label shown as a chip, e.g. Database or Scope.",
        },
        options: {
          type: "array",
          description:
            "Concrete answers the user can pick from. Prefer 2–5 short, distinct options.",
          items: {
            type: "object",
            properties: {
              label: { type: "string", description: "Short option label." },
              description: {
                type: "string",
                description: "Optional one-line explanation of the trade-off.",
              },
            },
            required: ["label"],
          },
        },
        multiple: {
          type: "boolean",
          description: "Allow selecting more than one option. Default false.",
        },
        allow_other: {
          type: "boolean",
          description:
            "Show a free-text field so the user can type an answer. Defaults to true when no options are given.",
        },
      },
      required: ["question"],
    },
  },
};

/** OpenAI / OpenRouter / Groq / Ollama / custom compatible tools array. */
export const OPENAI_TOOLS = (Object.keys(TOOL_JSON_SCHEMAS) as ToolName[]).map((name) => ({
  type: "function" as const,
  function: {
    name,
    description: TOOL_JSON_SCHEMAS[name].description,
    parameters: TOOL_JSON_SCHEMAS[name].parameters,
  },
}));

/** Anthropic `tools` array. */
export const ANTHROPIC_TOOLS = (Object.keys(TOOL_JSON_SCHEMAS) as ToolName[]).map((name) => ({
  name,
  description: TOOL_JSON_SCHEMAS[name].description,
  input_schema: TOOL_JSON_SCHEMAS[name].parameters,
}));

/** Gemini functionDeclarations. */
export const GEMINI_FUNCTION_DECLARATIONS = (Object.keys(TOOL_JSON_SCHEMAS) as ToolName[]).map((name) => ({
  name,
  description: TOOL_JSON_SCHEMAS[name].description,
  parameters: TOOL_JSON_SCHEMAS[name].parameters,
}));

export interface NativeToolAcc {
  id: string;
  name: string;
  arguments: string;
  /** Gemini: thoughtSignature captured from the emitting part. */
  thoughtSignature?: string;
}

function parseArgBlob(raw: string): Record<string, unknown> {
  const t = raw.trim();
  if (!t) return {};
  try {
    const v = JSON.parse(t) as unknown;
    if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {
    /* lenient retry below */
  }
  // Lenient retry for unescaped-backslash Windows paths etc.
  try {
    const v = JSON.parse(repairJsonBlob(t)) as unknown;
    if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {
    /* ignore */
  }
  return { _raw: t };
}

export function nativeAccToCalls(acc: NativeToolAcc[]): ToolCall[] {
  return acc
    .filter((a) => a.name)
    .map((a) => ({
      id: a.id || undefined,
      name: a.name as ToolName,
      arguments: parseArgBlob(a.arguments),
      ...(a.thoughtSignature ? { thoughtSignature: a.thoughtSignature } : {}),
    }));
}

/** Fold a provider stream/response chunk into accumulated native tool calls. */
export function ingestNativeChunk(json: unknown, acc: NativeToolAcc[]): void {
  if (!json || typeof json !== "object") return;
  const j = json as Record<string, unknown>;

  // Complete Anthropic responses use `content` with tool_use blocks (streaming
  // responses arrive as content_block_start/content_block_delta instead).
  const completeAnthropicContent = j.content as Array<Record<string, unknown>> | undefined;
  if (Array.isArray(completeAnthropicContent)) {
    for (const block of completeAnthropicContent) {
      if (block.type !== "tool_use") continue;
      acc.push({
        id: typeof block.id === "string" ? block.id : `ant_${acc.length}`,
        name: typeof block.name === "string" ? block.name : "",
        arguments:
          block.input && typeof block.input === "object"
            ? JSON.stringify(block.input)
            : "",
      });
    }
  }

  const ingestList = (list: unknown, indexed: boolean) => {
    if (!Array.isArray(list)) return;
    for (let i = 0; i < list.length; i++) {
      const tc = list[i] as Record<string, unknown>;
      if (!tc || typeof tc !== "object") continue;
      const idx = indexed && typeof tc.index === "number" ? tc.index : acc.length > 0 && !tc.id ? acc.length - 1 : acc.length;
      while (acc.length <= idx) acc.push({ id: "", name: "", arguments: "" });
      if (typeof tc.id === "string" && tc.id) acc[idx].id = tc.id;
      const fn = (tc.function as Record<string, unknown> | undefined) ?? tc;
      if (typeof fn.name === "string" && fn.name) acc[idx].name = fn.name;
      const args = fn.arguments ?? fn.args ?? fn.input;
      if (typeof args === "string") acc[idx].arguments += args;
      else if (args && typeof args === "object") acc[idx].arguments = JSON.stringify(args);
    }
  };

  const choices = j.choices as Array<Record<string, unknown>> | undefined;
  const choice = choices?.[0];
  const delta = choice?.delta as Record<string, unknown> | undefined;
  const msg = (choice?.message ?? j.message) as Record<string, unknown> | undefined;
  ingestList(delta?.tool_calls, true);
  ingestList(msg?.tool_calls, false);

  if (j.type === "content_block_start") {
    const cb = j.content_block as Record<string, unknown> | undefined;
    if (cb?.type === "tool_use") {
      const input = cb.input && typeof cb.input === "object" ? JSON.stringify(cb.input) : "";
      acc.push({
        id: typeof cb.id === "string" ? cb.id : `ant_${acc.length}`,
        name: typeof cb.name === "string" ? cb.name : "",
        arguments: input,
      });
    }
  }
  if (j.type === "content_block_delta") {
    const d = j.delta as Record<string, unknown> | undefined;
    if (d?.type === "input_json_delta" && acc.length > 0) {
      acc[acc.length - 1].arguments += String(d.partial_json ?? "");
    }
  }

  const parts =
    (j.candidates as Array<{ content?: { parts?: Array<Record<string, unknown>> } }> | undefined)?.[0]
      ?.content?.parts ?? [];
  for (const p of parts) {
    const fc = p?.functionCall as Record<string, unknown> | undefined;
    if (fc && typeof fc.name === "string") {
      acc.push({
        id: `gem_${acc.length}`,
        // Some Gemini models prefix function names with the default
        // namespace ("default_api:tool_name") — strip it so tool dispatch
        // still matches.
        name: fc.name.replace(/^default_api:/, ""),
        arguments: JSON.stringify(fc.args ?? fc.arguments ?? {}),
        // Thinking models attach an opaque signature to the functionCall
        // part; it must be echoed back when the call is replayed, or the
        // next request fails with 400 "missing a thought_signature".
        // Accept both REST spellings (camelCase / snake_case).
        thoughtSignature:
          (typeof p.thoughtSignature === "string" && p.thoughtSignature) ||
          (typeof p.thought_signature === "string" && p.thought_signature) ||
          undefined,
      });
    }
  }
}

export function agenticSystemPrompt(
  workspaceRoot?: string | null,
  editor?: EditorContext,
  mcpTools?: Array<{ server: string; tool: string; description: string; signature?: string }>
): string {
  const ws = workspaceRoot
    ? `Workspace root: ${workspaceRoot}\nPrefer paths relative to this root. Absolute paths also work.\n`
    : "If the user has not opened a folder, ask for a path or use absolute paths.\n";
  let ed = "";
  if (editor && editor.openPaths.length > 0) {
    ed += `\nOpen editor tabs: ${editor.openPaths.join(", ")}`;
    if (editor.activePath) {
      ed += `\nThe ACTIVE file the user is viewing: ${editor.activePath}. If the task says "this file" or "the current file" without naming one, use it.`;
    }
  }

  let mcp = "";
  if (mcpTools && mcpTools.length > 0) {
    mcp = "\\n\\n## DYNAMIC MCP MODULES\\n" + 
          "The following external tools are available via MCP. Call them as `mcp_<server>_<tool>`:\\n" +
          mcpTools.map(t => `- \`${t.server}_${t.tool}\`: ${t.description}${t.signature ? `\n  ${t.signature}` : ""}`).join("\\n");
  }

  return `${AGENTIC_PROMPT}\\n\\n${ws}${ed}${mcp}`;
}

/** True when running inside the Electron desktop shell (native bridge present). */
function inNativeShell(): boolean {
  const win = window as unknown as { neoDesktop?: unknown };
  return !!win.neoDesktop;
}

/** Browser fallback for non-native (dev in plain browser) — read-only ops only. */
async function browserFallback(name: string, args: Record<string, unknown>): Promise<ToolResult> {
  switch (name) {
    case "list_dir": {
      // Can't list a real directory in the browser; return a helpful message.
      return { ok: true, output: "Directory listing is only available in the Struct desktop app." };
    }
    case "read_file": {
      const path = String(args.path ?? "");
      try {
        const res = await fetch(path);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return { ok: true, output: await res.text() };
      } catch (e) {
        return { ok: false, output: `Failed to read ${path}: ${e instanceof Error ? e.message : String(e)}` };
      }
    }
    default:
      return {
        ok: false,
        output: `Tool "${name}" is only available in the Struct desktop app.`,
      };
  }
}

/** Desktop-aware fetch: loopback Ollama requests go through the Electron main
 * process (bypassing webview CORS / origin policy), everything else uses
 * plain fetch. Used by the web_fetch / web_search tools. */
async function platformFetch(url: string, init?: RequestInit): Promise<Response> {
  if (!inNativeShell()) return fetch(url, init);
  try {
    const parsed = new URL(url);
    if (
      (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost") &&
      parsed.port === "11434"
    ) {
      // Loopback Ollama: keep the renderer-side fetch (a spoofed Origin is all
      // the local server needs — no real CORS boundary here).
      const headers = new Headers(init?.headers);
      headers.set("Origin", "http://localhost");
      return await fetch(url, { ...init, headers });
    }
    // Everything else (search engines, fetched pages, APIs) goes through the
    // Electron main process: the webview runs with webSecurity enabled, and
    // those servers send no Access-Control-Allow-Origin, so a renderer-side
    // fetch would fail CORS on every engine.
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => {
      headers[k] = v;
    });
    const method = (init?.method ?? "GET").toUpperCase();
    const body =
      typeof init?.body === "string" && method !== "GET" && method !== "HEAD"
        ? init.body
        : undefined;
    const res = await invoke<{
      status: number;
      statusText: string;
      headers: Record<string, string>;
      body: string;
    }>("http_fetch", {
      url,
      method,
      headers,
      ...(body !== undefined ? { body } : {}),
    });
    // 204/205/304 responses cannot be constructed with a body.
    const bodyless =
      res.status === 204 || res.status === 205 || res.status === 304;
    return new Response(bodyless ? null : res.body, {
      status: res.status,
      statusText: res.statusText || "",
      headers: res.headers,
    });
  } catch (e) {
    throw new Error(
      `Native HTTP request failed: ${e instanceof Error ? e.message : String(e)}`,
      { cause: e }
    );
  }
}

/** Decode the HTML entities that show up in search-result text. */
function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#x2F;/g, "/")
    .replace(/&mdash;/g, "—")
    .replace(/&ndash;/g, "–")
    .replace(/&hellip;/g, "…")
    .replace(/&[a-z]+;/gi, "");
}

/** Strip tags and collapse whitespace from an HTML fragment. */
function stripHtml(html: string): string {
  return html.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
}

/** One parsed organic search result. */
export interface WebSearchResult {
  title: string;
  url: string;
  snippet: string;
}

/** Pull organic results out of DuckDuckGo's html endpoint output. */
function parseDdgResults(html: string, max: number): WebSearchResult[] {
  // DDG wraps external links in /l/?uddg=<encoded>&rut=… redirects.
  const decodeUrl = (href: string): string => {
    const m = /[?&]uddg=([^&]+)/.exec(href);
    if (m) {
      try {
        return decodeURIComponent(m[1]);
      } catch {
        return href;
      }
    }
    return href.startsWith("//") ? `https:${href}` : href;
  };
  return collectResults(html, max, /<a\s[^>]*class="[^"]*result__a[^"]*"[^>]*>([\s\S]*?)<\/a>/gi, /<a\s[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>/gi, decodeUrl);
}

/** Pull organic results out of DuckDuckGo's lite endpoint output. */
function parseDdgLiteResults(html: string, max: number): WebSearchResult[] {
  // Same /l/?uddg= redirect wrapping as the html endpoint. Note: the lite
  // endpoint renders attributes with single quotes — accept both styles.
  const decodeUrl = (href: string): string => {
    const m = /[?&]uddg=([^&]+)/.exec(href);
    if (m) {
      try {
        return decodeURIComponent(m[1]);
      } catch {
        return href;
      }
    }
    return href.startsWith("//") ? `https:${href}` : href;
  };
  return collectResults(
    html,
    max,
    /<a\s[^>]*class=['"]result-link['"][^>]*>([\s\S]*?)<\/a>/gi,
    /<td\s[^>]*class=['"]result-snippet['"][^>]*>([\s\S]*?)<\/td>/gi,
    decodeUrl
  );
}

/** Pair up result anchors with snippets in document order. */
function collectResults(
  html: string,
  max: number,
  anchorRe: RegExp,
  snippetRe: RegExp,
  decodeUrl: (href: string) => string
): WebSearchResult[] {
  const hrefRe = /href="([^"]*)"/i;
  const titles: Array<{ title: string; url: string }> = [];
  let m: RegExpExecArray | null;
  while ((m = anchorRe.exec(html)) !== null && titles.length < max) {
    const href = hrefRe.exec(m[0])?.[1] ?? "";
    titles.push({ title: decodeEntities(stripHtml(m[1])), url: decodeUrl(href) });
  }
  const snippets: string[] = [];
  while ((m = snippetRe.exec(html)) !== null && snippets.length < max) {
    snippets.push(decodeEntities(stripHtml(m[1])));
  }
  return titles.map((t, i) => ({ ...t, snippet: snippets[i] ?? "" }));
}

/** Headers that make the request look like a real browser. Search engines
 * fingerprint non-browser clients (reqwest's default UA) and serve
 * anti-bot challenge pages instead of results. */
const BROWSER_HEADERS: Record<string, string> = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

/** True when the engine served an anti-bot challenge instead of results. */
function looksLikeChallenge(body: string): boolean {
  return /anomaly|challenge|captcha|verify you are/i.test(body);
}

async function searchViaDdgHtml(query: string): Promise<WebSearchResult[] | null> {
  const res = await platformFetch(
    `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`,
    { method: "GET", headers: BROWSER_HEADERS }
  );
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const html = await res.text();
  // DDG returns HTTP 202 + a challenge page when it flags the client — that
  // must be treated as an engine failure, not "no results".
  if (looksLikeChallenge(html)) return null;
  return parseDdgResults(html, 8);
}

async function searchViaDdgLite(query: string): Promise<WebSearchResult[] | null> {
  const res = await platformFetch(
    `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(query)}`,
    { method: "GET", headers: BROWSER_HEADERS }
  );
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const html = await res.text();
  if (looksLikeChallenge(html)) return null;
  return parseDdgLiteResults(html, 8);
}

/** Extract one tag's content from an RSS <item>, handling CDATA. */
function xmlField(item: string, tag: string): string {
  const re = new RegExp(
    `<${tag}>(?:<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>|([\\s\\S]*?))</${tag}>`,
    "i"
  );
  const m = re.exec(item);
  return decodeEntities(stripHtml(m ? (m[1] ?? m[2] ?? "") : ""));
}

async function searchViaBingRss(query: string): Promise<WebSearchResult[] | null> {
  // Bing's RSS output is machine-friendly XML and the most bot-tolerant of
  // the free endpoints — the reliable last fallback.
  const res = await platformFetch(
    `https://www.bing.com/search?q=${encodeURIComponent(query)}&format=rss&count=10`,
    { method: "GET", headers: BROWSER_HEADERS }
  );
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const xml = await res.text();
  const itemRe = /<item>([\s\S]*?)<\/item>/gi;
  const results: WebSearchResult[] = [];
  let m: RegExpExecArray | null;
  while ((m = itemRe.exec(xml)) !== null && results.length < 8) {
    const title = xmlField(m[1], "title");
    const url = xmlField(m[1], "link");
    const snippet = xmlField(m[1], "description");
    if (title && url) results.push({ title, url, snippet });
  }
  return results.length > 0 ? results : null;
}

/** Snapshot of the user's editor state handed to editor-aware tools. */
export interface EditorContext {
  /** Paths of all currently open editor tabs. */
  openPaths: string[];
  /** Path of the focused/active tab, if any. */
  activePath: string | null;
  /** Returns the live (possibly unsaved) buffer contents for an open path. */
  getTabContent?: (path: string) => string | null;
  openBrowserPreview?: (url: string) => Promise<string>;
  /** Show the agent's clarifying question and resolve with the user's answer
   *  (or `null` if they skipped it). */
  askUser?: (question: QnaQuestion) => Promise<QnaAnswer | null>;
  /** Generative image edit of whatever is open in the Media Editor (needs a
   *  cloud image model). Returns the saved file path. */
  aiEditImage?: (prompt: string, model?: string) => Promise<string>;
  /** Generate an image/video with whichever backend is connected; saves the
   *  result and opens it in the Media Editor. */
  generateMedia?: (args: {
    kind: "image" | "video";
    prompt: string;
    model?: string;
    imageUrl?: string;
    duration?: number;
  }) => Promise<{ path?: string; dataUrl?: string; note?: string }>;
}

/**
 * Burn a real-coordinate grid (and, when known, a pointer marker) into a
 * screenshot before the model sees it.
 *
 * Models are bad at converting "the button is at about 40% across this
 * 1400px-wide image of a 1920px screen" into screen pixels — that mental
 * multiplication is exactly where hallucinated clicks come from. Labelling
 * gridlines with the REAL screen coordinates lets the model read the answer
 * off the image instead of computing it, and the pointer marker lets it
 * verify where the cursor actually is relative to the target *before*
 * clicking. Any failure (decode error, no canvas) returns the original
 * image untouched.
 */
export async function annotateScreenshot(
  dataUrl: string,
  opts: {
    /** Real screen/desktop width the pointer tools use. */
    screenWidth: number;
    screenHeight: number;
    originX?: number;
    originY?: number;
    pointer?: { x: number; y: number } | null;
  },
): Promise<string> {
  const { screenWidth, screenHeight } = opts;
  const originX = opts.originX ?? 0;
  const originY = opts.originY ?? 0;
  if (!dataUrl.startsWith("data:") || !(screenWidth > 0) || !(screenHeight > 0)) return dataUrl;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      const timer = setTimeout(() => reject(new Error("screenshot decode timed out")), 3000);
      el.onload = () => {
        clearTimeout(timer);
        resolve(el);
      };
      el.onerror = () => {
        clearTimeout(timer);
        reject(new Error("screenshot decode failed"));
      };
      el.src = dataUrl;
    });
    const imgW = img.naturalWidth || img.width;
    const imgH = img.naturalHeight || img.height;
    if (!(imgW > 0) || !(imgH > 0)) return dataUrl;
    const canvas = document.createElement("canvas");
    canvas.width = imgW;
    canvas.height = imgH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return dataUrl;
    ctx.drawImage(img, 0, 0, imgW, imgH);

    const toImageX = (sx: number) => ((sx - originX) / screenWidth) * imgW;
    const toImageY = (sy: number) => ((sy - originY) / screenHeight) * imgH;

    // Grid step in real screen pixels: roughly ten divisions across.
    const rawStep = Math.max(screenWidth / 10, screenHeight / 8);
    const steps = [25, 50, 100, 200, 250, 500, 1000];
    const step = steps.find((s) => s >= rawStep) ?? 1000;
    const fontPx = Math.max(10, Math.round(imgW * 0.014));
    ctx.font = `600 ${fontPx}px sans-serif`;
    ctx.lineWidth = Math.max(1, Math.round(imgW / 1200));

    const label = (text: string, x: number, y: number, alignRight = false) => {
      const w = ctx.measureText(text).width;
      const lx = alignRight ? x - w - 4 : x + 4;
      ctx.fillStyle = "rgba(0,0,0,0.65)";
      ctx.fillRect(lx - 2, y - fontPx - 2, w + 4, fontPx + 5);
      ctx.fillStyle = "#ff5a5a";
      ctx.fillText(text, lx, y + 1);
    };

    ctx.strokeStyle = "rgba(255,60,60,0.55)";
    ctx.beginPath();
    for (let sx = originX; sx <= originX + screenWidth; sx += step) {
      const ix = Math.round(toImageX(sx)) + 0.5;
      ctx.moveTo(ix, 0);
      ctx.lineTo(ix, imgH);
    }
    for (let sy = originY; sy <= originY + screenHeight; sy += step) {
      const iy = Math.round(toImageY(sy)) + 0.5;
      ctx.moveTo(0, iy);
      ctx.lineTo(imgW, iy);
    }
    ctx.stroke();

    // Coordinate labels: X along the top edge, Y along the left edge.
    for (let sx = originX; sx <= originX + screenWidth; sx += step) {
      label(String(sx), Math.round(toImageX(sx)), fontPx + 4);
    }
    let firstY = true;
    for (let sy = originY; sy <= originY + screenHeight; sy += step) {
      // Skip the corner label: it duplicates the X=origin label.
      if (firstY) {
        firstY = false;
        continue;
      }
      label(String(sy), 2, Math.round(toImageY(sy)) + fontPx + 4);
    }

    // Pointer marker: where the cursor actually is, in image space.
    const p = opts.pointer;
    if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) {
      const ix = toImageX(p.x);
      const iy = toImageY(p.y);
      if (ix >= 0 && ix <= imgW && iy >= 0 && iy <= imgH) {
        const r = Math.max(7, Math.round(imgW * 0.011));
        ctx.strokeStyle = "#22d3ee";
        ctx.lineWidth = Math.max(2, Math.round(imgW / 600));
        ctx.beginPath();
        ctx.arc(ix, iy, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(ix - r * 1.8, iy);
        ctx.lineTo(ix + r * 1.8, iy);
        ctx.moveTo(ix, iy - r * 1.8);
        ctx.lineTo(ix, iy + r * 1.8);
        ctx.stroke();
        label(`pointer ${Math.round(p.x)},${Math.round(p.y)}`, Math.round(ix) + r + 4, Math.round(iy) + r);
      }
    }

    return canvas.toDataURL("image/jpeg", 0.85);
  } catch {
    return dataUrl;
  }
}

/** Small JPEG thumbnail of an image data URL (activity-feed display). */
async function thumbnailOf(dataUrl: string, maxWidth = 480): Promise<string | null> {
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      const timer = setTimeout(() => reject(new Error("decode timed out")), 3000);
      el.onload = () => {
        clearTimeout(timer);
        resolve(el);
      };
      el.onerror = () => {
        clearTimeout(timer);
        reject(new Error("decode failed"));
      };
      el.src = dataUrl;
    });
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!(w > 0) || !(h > 0)) return null;
    const scale = Math.min(1, maxWidth / w);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.72);
  } catch {
    return null;
  }
}

/**
 * Execute a single tool call. Returns a ToolResult that is fed back to the
 * model as a `<tool_result>` block.
 */
async function executeToolUncached(
  name: string,
  args: Record<string, unknown>,
  workspaceRoot?: string | null,
  editor?: EditorContext,
  swarm?: SwarmContext,
  desktop?: ToolDesktop,
  noVision?: boolean
): Promise<ToolResult> {
  const computerInvoke = <T = unknown>(
    command: string,
    payload?: Record<string, unknown>
  ) => (desktop ? desktop.invoke<T>(command, payload) : invoke<T>(command, payload));

  // A text-only model cannot see screenshots, so coordinate-based pointer
  // actions from it are pure guesses (observed in practice: endless clicks
  // at (0,0)/(1,1)). Refuse them and redirect to keyboard/command paths
  // that genuinely work blind (close focused window, list/close windows by
  // title, launch apps) instead of letting it click at random places.
  const blindClickRefusal: ToolResult = {
    ok: false,
    output:
      "Refused: you cannot see the screen (this model does not accept images — screenshot results omit the image), " +
      "so any mouse coordinates would be pure guesses. Do NOT guess coordinates. Use paths that work without vision: " +
      'computer_key with shortcuts (e.g. "alt+Tab" switches windows, "super" opens the launcher) or computer_close_app(name) to close another app, ' +
      "computer_open_app to launch programs, computer_type into the focused window, or run_command with window tools " +
      '(e.g. `wmctrl -l` lists windows, `xdotool search --name "<title>" windowclose` closes a window by title). ' +
      "If the task truly requires pointing at something visual, tell the user this model is text-only and a vision model is needed.",
  };

  /* ── Shared helpers for the media tools ──────────────────────────────── */
  const isWindowsShell =
    typeof window !== "undefined" && window.neoDesktop?.platform === "win32";
  /** Quote for the shell run_command actually uses (PowerShell on Windows). */
  const shQuote = (p: string) =>
    isWindowsShell ? `'${p.replace(/'/g, "''")}'` : `'${p.replace(/'/g, `'\\''`)}'`;
  const runShell = async (
    command: string,
    timeoutSecs = 300,
  ): Promise<{ exitCode: number; stdout: string; stderr: string }> => {
    const res = await invoke<Record<string, unknown>>("run_command", {
      command,
      cwd: workspaceRoot ?? null,
      timeoutSecs,
      background: false,
    });
    return {
      exitCode: typeof res.exitCode === "number" ? res.exitCode : -1,
      stdout: typeof res.stdout === "string" ? res.stdout : "",
      stderr: typeof res.stderr === "string" ? res.stderr : "",
    };
  };
  const ffmpegMissing = (r: { exitCode: number; stdout: string; stderr: string }) =>
    r.exitCode !== 0 && /command not found|No such file or directory/i.test(`${r.stdout}\n${r.stderr}`);
  /** Download a finished Higgsfield job into the workspace and build its result. */
  const finishHiggsfieldJob = async (job: HiggsfieldJob): Promise<ToolResult> => {
    if (job.status === "failed" || job.status === "nsfw" || job.status === "canceled") {
      return {
        ok: false,
        output: `Higgsfield generation ${job.status} (request ${job.requestId})${job.error ? `: ${job.error}` : ""}. Failed generations are not billed.`,
        data: { higgsfield: job },
      };
    }
    if (job.status !== "completed") {
      return {
        ok: true,
        output:
          `Higgsfield generation still ${job.status} (request ${job.requestId}). ` +
          "Call higgsfield_job_status with this request_id later to collect the result — outputs expire, so check back within a few hours.",
        data: { higgsfield: job },
      };
    }
    const lines: string[] = [
      `Higgsfield ${job.kind} ready (request ${job.requestId}, model ${job.model}).`,
    ];
    let images: string[] | undefined;
    if (job.kind === "image" && job.imageUrls.length) {
      const saved: string[] = [];
      for (let i = 0; i < job.imageUrls.length; i++) {
        saved.push(await downloadToWorkspace(job.imageUrls[i], workspaceRoot, `higgsfield-img-${i}`));
      }
      lines.push(`Saved to: ${saved.join(", ")}`);
      lines.push(`Remote URL(s): ${job.imageUrls.join(", ")}`);
      // Surface the result in the Media Editor so the user (and you, via
      // snapshot) can immediately keep editing it.
      requestOpenMediaEditor(saved[0]);
      lines.push("Opened the result in the Media Editor — snapshot/apply tools can keep editing it.");
      if (!noVision) {
        const dataUrl = (await fetchAsDataUrl(job.imageUrls[0])) ?? undefined;
        if (dataUrl) images = [dataUrl];
      }
    } else if (job.kind === "video" && job.videoUrl) {
      const saved = await downloadToWorkspace(job.videoUrl, workspaceRoot, "higgsfield-video");
      lines.push(`Saved to: ${saved}`, `Remote URL: ${job.videoUrl}`);
      requestOpenMediaEditor(saved);
      lines.push("Opened the result in the Media Editor — snapshot/apply tools can keep editing it.");
    } else {
      lines.push("Completed but the API returned no output URL — check the request in the Higgsfield console.");
    }
    if (job.expiresAt) lines.push(`Remote URLs expire at ${job.expiresAt} (local copy is permanent).`);
    return { ok: true, output: lines.join("\n"), data: { higgsfield: job }, images };
  };
  const higgsfieldNotConnected = (): ToolResult => ({
    ok: false,
    output:
      "Higgsfield is not connected. Tell the user to open Settings → PlugIns → Higgsfield, paste an API key from https://open.higgsfield.ai (top up the balance first — minimum $5), and connect. Do not retry until they confirm.",
  });
  const summarizeMediaState = (s: MediaEditorState): string =>
    s.kind === "image"
      ? `Image ${s.width}x${s.height}, adjustments=${JSON.stringify(s.adjustments)}, exposure=${s.exposure}, temperature=${s.temperature}, tint=${s.tint}, sharpen=${s.sharpen}, vignette=${s.vignette}, rotation=${s.rotation}, flipH=${s.flipH}, flipV=${s.flipV}, crop=${s.crop ? JSON.stringify(s.crop) : "none"}, resizeWidth=${s.resizeWidth ?? "source"}, border=${s.borderWidth} ${s.borderColor}, cornerRadius=${s.cornerRadius}, offset=${JSON.stringify(s.offset)}, brushStrokes=${s.strokes.length}, texts=${s.texts.length}, shapes=${(s.shapes ?? []).length}, redactions=${(s.redactions ?? []).length}`
      : `Video ${s.width ?? "?"}x${s.height ?? "?"} duration=${s.durationSecs.toFixed(2)}s, trim=${s.trimStartSecs.toFixed(2)}s..${s.trimEndSecs.toFixed(2)}s, playhead=${s.currentSecs.toFixed(2)}s, offset=${JSON.stringify(s.offset)}, rotation=${s.rotation}, flipH=${s.flipH}, flipV=${s.flipV}, exportSpeed=${s.exportSpeed}, exportHeight=${s.exportHeight ?? "source"}, crf=${s.exportCrf}, fades=${s.fadeInSecs}/${s.fadeOutSecs}s, reverse=${s.reverse}, mute=${s.muteAudio}, caption=${s.captionEnabled ? JSON.stringify(s.captionText) : "off"}, crop=${s.crop ? JSON.stringify(s.crop) : "none"}, denoise=${s.denoise}, deinterlace=${s.deinterlace}, stabilize=${s.stabilize}, normalizeAudio=${s.normalizeAudio}, audioGain=${s.audioVolumeDb}dB, loopCount=${s.loopCount}, boomerang=${s.boomerang}`;

  if (name === "open_browser_preview") {
    const url = typeof args.url === "string" ? args.url.trim() : "";
    if (!url) return { ok: false, output: "A URL is required." };
    if (!editor?.openBrowserPreview) {
      return { ok: false, output: "The in-app browser preview is unavailable in this environment." };
    }
    try {
      return { ok: true, output: await editor.openBrowserPreview(url) };
    } catch (error) {
      return {
        ok: false,
        output: `Could not open the browser preview: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }
  if (name === "ask_user") {
    const question = typeof args.question === "string" ? args.question.trim() : "";
    if (!question) return { ok: false, output: "A question is required." };
    if (!editor?.askUser) {
      return {
        ok: false,
        output:
          "The question UI is unavailable in this environment. Ask the user in plain text instead.",
      };
    }
    const header =
      typeof args.header === "string" && args.header.trim()
        ? args.header.trim()
        : undefined;
    const options: QnaOption[] = (Array.isArray(args.options) ? args.options : [])
      .map((raw) => {
        if (typeof raw === "string") return raw.trim() ? { label: raw.trim() } : null;
        if (raw && typeof raw === "object") {
          const item = raw as Record<string, unknown>;
          const label = typeof item.label === "string" ? item.label.trim() : "";
          if (!label) return null;
          const description =
            typeof item.description === "string" && item.description.trim()
              ? item.description.trim()
              : undefined;
          return { label, description };
        }
        return null;
      })
      .filter((option): option is QnaOption => option !== null);
    try {
      const answer = await editor.askUser({
        id: activityId(),
        header,
        question,
        options,
        multiple: args.multiple === true,
        allowOther: args.allow_other === true,
      });
      if (!answer) {
        return {
          ok: true,
          output:
            "The user skipped the question without answering. Do not ask it again; proceed with a sensible default or explain what you need.",
        };
      }
      const parts: string[] = [];
      if (answer.selected.length > 0) parts.push(answer.selected.join(", "));
      if (answer.other) parts.push(answer.other);
      return { ok: true, output: `The user answered: ${parts.join(" — ")}` };
    } catch (error) {
      return {
        ok: false,
        output: `Could not collect an answer: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }
  // Editor-aware tools operate on open tabs; they take no paths, so run them
  // before path resolution.
  if (name === "get_open_files") {
    const e = editor ?? { openPaths: [], activePath: null };
    if (e.openPaths.length === 0)
      return { ok: true, output: "No files are currently open in the editor." };
    const lines = e.openPaths.map((p) =>
      p === e.activePath ? `[ACTIVE] ${p}` : `        ${p}`
    );
    return { ok: true, output: `Open editor tabs:\n${lines.join("\n")}` };
  }
  if (name === "read_active_file") {
    if (!editor?.activePath)
      return { ok: false, output: "No file is currently active in the editor." };
    const content = editor.getTabContent?.(editor.activePath);
    if (content == null)
      return { ok: false, output: "Could not read the active tab's contents." };
    const MAX_READ = 12000;
    const out =
      content.length <= MAX_READ
        ? content
        : `${content.slice(0, MAX_READ)}\n... [truncated, ${content.length - MAX_READ} chars omitted]`;
    return { ok: true, output: `${editor.activePath}:\n${out}` };
  }
  const resolved: Record<string, unknown> = { ...args };
  if (typeof resolved.path === "string") {
    // Sanitize model-supplied paths: strip wrapping quotes, whitespace and
    // invisible characters that make the OS reject an otherwise-correct
    // path (these fail IDENTICALLY every retry, tripping the loop breaker).
    resolved.path = resolveFsPath(
      resolved.path
        .replace(/^["']+|["']+$/g, "")
        .replace(/[\u200b-\u200f\u2028\u2029\ufeff]/g, "")
        .trim(),
      workspaceRoot
    );
  }
  if (typeof resolved.new_path === "string") {
    resolved.new_path = resolveFsPath(resolved.new_path, workspaceRoot);
  }
  args = resolved;
  if (!inNativeShell()) {
    return browserFallback(name, args);
  }
  try {
    switch (name) {
      case "read_file": {
        const content = await invoke<string>("fs_read_file", { path: String(args.path ?? "") });
        // Smart truncation: keep the model oriented by reporting the file's
        // size and pointing at read_file_range instead of dumping everything.
        const MAX_READ = 60000;
        if (content.length <= MAX_READ) return { ok: true, output: content };
        const NL_CH = String.fromCharCode(10);
        const totalLines = content.split(NL_CH).length;
        const head = Math.floor(MAX_READ * 0.7);
        const tail = MAX_READ - head;
        const headLine = content.slice(0, head).split(NL_CH).length;
        const tailStartLine = content.slice(0, content.length - tail).split(NL_CH).length;
        return {
          ok: true,
          output:
            `[Truncated preview — file has ${totalLines} lines / ${content.length} chars.` +
            ` Use read_file_range(start_line=${headLine + 1}, end_line=${tailStartLine - 1}) for the middle section.]` +
            `${NL_CH}${content.slice(0, head)}${NL_CH}… [${content.length - head - tail} chars omitted] …${NL_CH}` +
            content.slice(content.length - tail),
        };
      }
      case "read_file_range":
        return {
          ok: true,
          output: await invoke<string>("fs_read_file_range", {
            path: String(args.path ?? ""),
            startLine: Number(args.start_line ?? 1),
            endLine: Number(args.end_line ?? 0),
          }),
        };
      case "write_file":
        await invoke("fs_write_file", {
          path: String(args.path ?? ""),
          content: String(args.content ?? ""),
        });
        return { ok: true, output: `Wrote ${String(args.path)} (${String(args.content ?? "").length} chars).` };
      case "append_file":
        await invoke("fs_append_file", {
          path: String(args.path ?? ""),
          content: String(args.content ?? ""),
        });
        return { ok: true, output: `Appended ${String(args.content ?? "").length} chars to ${String(args.path)}.` };
      case "replace_in_file": {
        const replaceAll = args.all === true;
        await invoke("fs_replace_in_file", {
          path: String(args.path ?? ""),
          search: String(args.search ?? ""),
          replace: String(args.replace ?? ""),
          all: replaceAll,
        });
        return {
          ok: true,
          output: `Replaced ${replaceAll ? "all occurrences" : "first occurrence"} in ${String(args.path)}.`,
        };
      }
      case "delete_file":
        await invoke("fs_delete_file", { path: String(args.path ?? "") });
        return { ok: true, output: `Deleted file ${String(args.path)}.` };
      case "copy_file":
        await invoke("fs_copy_file", {
          path: String(args.path ?? ""),
          newPath: String(args.new_path ?? ""),
        });
        return { ok: true, output: `Copied ${String(args.path)} → ${String(args.new_path)}.` };
      case "file_info": {
        const stat = await invoke<{
          path: string;
          isDir: boolean;
          size: number | null;
          modified: number | null;
        }>("fs_stat", { path: String(args.path ?? "") });
        const lines = [
          `Path: ${stat.path}`,
          `Type: ${stat.isDir ? "directory" : "file"}`,
          stat.isDir ? null : `Size: ${stat.size ?? "?"} bytes`,
          stat.modified ? `Modified: ${new Date(stat.modified).toISOString()}` : null,
        ].filter((l): l is string => l !== null);
        return { ok: true, output: lines.join("\n"), data: stat };
      }
      case "edit_file_lines": {
        const startL = Number(args.start_line ?? 1);
        const endL = Number(args.end_line ?? 0);
        await invoke("fs_write_file_range", {
          path: String(args.path ?? ""),
          startLine: startL,
          endLine: endL,
          content: String(args.content ?? ""),
        });
        return {
          ok: true,
          output: `Replaced lines ${startL}-${endL === 0 ? "EOF" : endL} in ${String(args.path)}.`,
        };
      }
      case "git_status":
      case "git_diff":
      case "git_commit": {
        if (!workspaceRoot) {
          return { ok: false, output: "No workspace folder is open, so git tools are unavailable." };
        }
        const runGit = async (command: string, timeoutSecs = 60) =>
          invoke<{ exitCode: number; stdout: string; stderr: string; timedOut: boolean }>(
            "run_command",
            { command, cwd: workspaceRoot, timeoutSecs }
          );
        if (name === "git_status") {
          const r = await runGit("git status --porcelain=v1 -b", 30);
          return {
            ok: r.exitCode === 0,
            output:
              r.exitCode === 0
                ? r.stdout.trim() || "(clean working tree — no changes)"
                : `git status failed:\n${(r.stderr || r.stdout).slice(0, 4000)}`,
          };
        }
        if (name === "git_diff") {
          const r = await runGit(args.staged === true ? "git diff --cached" : "git diff", 60);
          const out = `${r.stdout}\n${r.stderr}`.trim();
          const MAX_DIFF = 12000;
          return {
            ok: r.exitCode === 0,
            output:
              r.exitCode === 0
                ? out.length <= MAX_DIFF
                  ? out || "(no changes)"
                  : `${out.slice(0, MAX_DIFF)}\n... [${out.length - MAX_DIFF} chars truncated]`
                : `git diff failed:\n${out.slice(0, 4000)}`,
          };
        }
        // git_commit
        const message = String(args.message ?? "").trim();
        if (!message) {
          return { ok: false, output: "git_commit requires a non-empty commit message." };
        }
        const add = await runGit("git add -A", 60);
        if (add.exitCode !== 0) {
          return {
            ok: false,
            output: `git add -A failed:\n${(add.stderr || add.stdout).slice(0, 4000)}`,
          };
        }
        const commit = await runGit(`git commit -m ${shQuote(message)}`, 60);
        return {
          ok: commit.exitCode === 0,
          output:
            commit.exitCode === 0
              ? (commit.stdout || "Committed.").trim()
              : `git commit failed:\n${(commit.stderr || commit.stdout).slice(0, 4000)}`,
        };
      }
      case "http_request": {
        const method = String(args.method ?? "GET").toUpperCase();
        const url = String(args.url ?? "").trim();
        if (!/^https?:\/\//i.test(url)) {
          return { ok: false, output: "http_request requires an absolute http(s) URL." };
        }
        const headers: Record<string, string> = { ...BROWSER_HEADERS };
        const headerText = typeof args.headers === "string" ? args.headers : "";
        for (const line of headerText.split("\n")) {
          const idx = line.indexOf(":");
          if (idx > 0) headers[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
        }
        const bodyText = typeof args.body === "string" ? args.body : "";
        const hasBody = bodyText.length > 0 && method !== "GET" && method !== "HEAD";
        const res = await platformFetch(url, {
          method,
          headers,
          ...(hasBody ? { body: bodyText } : {}),
        });
        const text = (await res.text().catch(() => "")) ?? "";
        const MAX_HTTP = 16000;
        const excerpt =
          text.length <= MAX_HTTP
            ? text
            : `${text.slice(0, MAX_HTTP)}\n... [${text.length - MAX_HTTP} chars truncated]`;
        return { ok: res.ok, output: `HTTP ${res.status} ${res.statusText}\n${excerpt}` };
      }
      case "env_info": {
        const nav = navigator as Navigator & { platform?: string };
        const lines = [
          `User agent: ${nav.userAgent}`,
          `Platform: ${nav.platform ?? "unknown"}`,
          `Languages: ${navigator.languages?.join(", ") ?? navigator.language}`,
          workspaceRoot ? `Workspace: ${workspaceRoot}` : "Workspace: (none open)",
          `Local time: ${new Date().toString()}`,
        ];
        return { ok: true, output: lines.join("\n") };
      }
      case "delete_dir":
        await invoke("fs_delete_dir", { path: String(args.path ?? "") });
        return { ok: true, output: `Deleted directory ${String(args.path)}.` };
      case "create_dir":
        await invoke("fs_create_dir", { path: String(args.path ?? "") });
        return { ok: true, output: `Created directory ${String(args.path)}.` };
      case "list_dir": {
        const runList = (dir: string) =>
          invoke<FsEntry[]>("fs_list_dir", { path: dir });
        const requested = String(args.path ?? "").trim();
        if ((requested === "." || requested === "") && !workspaceRoot) {
          return {
            ok: false,
            output:
              "No working directory is available and no file is active. Use an absolute path (e.g. /home/user/project or C:\\Users\\me\\project), or ask the user to open a folder from the sidebar or a file in the editor first.",
          };
        }
        let entries: FsEntry[];
        try {
          entries = await runList(requested || String(workspaceRoot ?? "."));
        } catch (err) {
          if (workspaceRoot && requested && resolveFsPath(requested, workspaceRoot) !== workspaceRoot) {
            entries = await runList(workspaceRoot);
          } else {
            throw err;
          }
        }
        const lines = entries.map((e) => {
          const kind = e.is_dir ? "dir " : "file";
          const size = e.size != null ? ` (${e.size} bytes)` : "";
          return `${kind}  ${e.name}${size}`;
        });
        return {
          ok: true,
          output: lines.length > 0 ? lines.join("\n") : "(empty directory)",
          data: entries,
        };
      }
      case "search_files": {
        const runSearch = (dir: string) =>
          invoke<string[]>("fs_search_files", {
            path: dir,
            pattern: String(args.pattern ?? ""),
            content: Boolean(args.content ?? false),
          });
        const requested = String(args.path ?? "").trim();
        let hits: string[];
        try {
          hits = await runSearch(requested || String(workspaceRoot ?? "."));
        } catch (err) {
          if (workspaceRoot && requested) {
            // The model guessed a directory that doesn't exist — retry from
            // the workspace root so one bad guess doesn't kill the task.
            hits = await runSearch(workspaceRoot);
          } else {
            throw err;
          }
        }
        return {
          ok: true,
          output: hits.length > 0 ? hits.join("\n") : "No matches found.",
        };
      }
      case "rename":
        await invoke("fs_rename", {
          path: String(args.path ?? ""),
          newPath: String(args.new_path ?? ""),
        });
        return { ok: true, output: `Renamed ${String(args.path)} -> ${String(args.new_path)}.` };
      case "run_command": {
        const cwdArg = typeof args.cwd === "string" && args.cwd.trim() ? args.cwd.trim() : null;
        const res = await invoke<Record<string, unknown>>("run_command", {
          command: String(args.command ?? ""),
          cwd: cwdArg ? resolveFsPath(cwdArg, workspaceRoot) : (workspaceRoot ?? null),
          timeoutSecs: typeof args.timeout_secs === "number" ? Math.round(args.timeout_secs) : null,
          background: args.background === true,
        });
        if (res.background === true) {
          const output = [
            res.ready === true
              ? "Background process reports ready."
              : res.running === true
                ? "Background process started and is still initializing."
                : `Background process exited with code ${String(res.exitCode)} before becoming ready.`,
            typeof res.pid === "number" ? `PID: ${res.pid}` : "",
            typeof res.stdout === "string" && res.stdout.trim() ? `stdout:\n${res.stdout.trim()}` : "",
            typeof res.stderr === "string" && res.stderr.trim() ? `stderr:\n${res.stderr.trim()}` : "",
          ].filter(Boolean);
          return {
            ok: res.running === true && res.exitCode == null,
            output: output.join("\n\n"),
          };
        }
        const timedOut = Boolean(res.timedOut);
        const exitCode = res.exitCode as number | null;
        // Cap streams — massive outputs blow up downstream diff/render paths.
        const CAP = 24000;
        const cap = (t: string): string =>
          t.length > CAP ? `${t.slice(0, CAP)}\n...[truncated ${t.length - CAP} chars]` : t;
        const stdout = cap(String(res.stdout ?? "").trim());
        const stderr = cap(String(res.stderr ?? "").trim());
        const NL_CH2 = String.fromCharCode(10);
        const parts: string[] = [];
        if (timedOut) parts.push("Command timed out and was killed.");
        else parts.push(`Exit code: ${exitCode}`);
        if (stdout) parts.push(`stdout:${NL_CH2}${stdout}`);
        if (stderr) parts.push(`stderr:${NL_CH2}${stderr}`);
        return { ok: !timedOut && exitCode === 0, output: parts.join(`${NL_CH2}${NL_CH2}`) };
      }
      case "web_search": {
        // Real web search with a fallback chain: search engines serve
        // anti-bot challenges to non-browser clients (the Tauri HTTP plugin
        // identifies as reqwest by default), so we try multiple engines and
        // stop the model from retrying identically when all fail.
        const query = String(args.query ?? "").trim();
        if (!query) {
          return {
            ok: false,
            output:
              'No search query provided. Emit the query argument, e.g. {"name": "web_search", "arguments": {"query": "latest news Nepal floods"}}.',
          };
        }
        const engines: Array<{ name: string; run: () => Promise<WebSearchResult[] | null> }> = [
          { name: "duckduckgo", run: () => searchViaDdgHtml(query) },
          { name: "duckduckgo-lite", run: () => searchViaDdgLite(query) },
          { name: "bing", run: () => searchViaBingRss(query) },
        ];
        const failures: string[] = [];
        for (const engine of engines) {
          try {
            const results = await engine.run();
            if (results && results.length > 0) {
              const formatted = results.map(
                (r, i) => `${i + 1}. ${r.title}\n   ${r.url}\n   ${r.snippet}`
              );
              const out = `Web search results for "${query}" (via ${engine.name}):\n\n${formatted.join("\n\n")}`;
              return {
                ok: true,
                output: out.length > 12000 ? `${out.slice(0, 12000)}\n... [truncated]` : out,
                // Structured payload so the activity feed can render these as
                // clickable links instead of a wall of plain text.
                data: results,
              };
            }
            failures.push(`${engine.name}: no parseable results`);
          } catch (e) {
            failures.push(`${engine.name}: ${e instanceof Error ? e.message : String(e)}`);
          }
        }
        return {
          ok: false,
          output:
            `Web search failed on all engines (${failures.join("; ")}). ` +
            `Do NOT retry web_search for this query — answer from your existing knowledge instead, ` +
            `or use web_fetch on a specific URL if the user provided one.` +
            (!inNativeShell()
              ? ` (Note: plain-browser dev mode blocks cross-origin requests via CORS — use the Struct desktop app for web access.)`
              : ""),
        };
      }
      case "web_fetch": {
        // Normalize the URL: weak models often emit bare domains, wrapping
        // quotes or paths with unencoded spaces.
        const rawUrl = String(args.url ?? "")
          .replace(/^["']+|["']+$/g, "")
          .trim();
        if (!rawUrl) {
          return {
            ok: false,
            output:
              'No URL provided. Emit the url argument, e.g. {"name": "web_fetch", "arguments": {"url": "https://example.com/page"}}.',
          };
        }
        let url = rawUrl;
        if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
        try {
          // Browser-like headers — many sites 403 the default reqwest UA.
          const res = await platformFetch(url, { headers: BROWSER_HEADERS, redirect: "follow" });
          if (!res.ok) {
            const status = res.status;
            let hint: string;
            if (status === 401 || status === 403) {
              hint =
                "This site blocks automated readers. Do NOT retry this URL — use web_search on the topic instead, or fetch a different site.";
            } else if (status === 404 || status === 410) {
              hint =
                "That exact page does not exist. Do NOT retry this URL — use web_search to find the correct URL, or fetch the site's section/page that web_search listed.";
            } else {
              hint = "Do NOT retry this URL unchanged.";
            }
            return { ok: false, output: `Failed to fetch ${url}: HTTP ${status}. ${hint}` };
          }
          const text = await res.text();
          if (looksLikeChallenge(text)) {
            return {
              ok: false,
              output: `Failed to fetch ${url}: the site served an anti-bot challenge instead of content. Do NOT retry this URL — use web_search on the topic instead, or fetch a different site.`,
            };
          }
          // Simple cleanup to avoid blowing up the context window with raw HTML.
          const cleaned = text.replace(/<script\b[^>]*>([\s\S]*?)<\/script>/gim, "")
                             .replace(/<style\b[^>]*>([\s\S]*?)<\/style>/gi, "")
                             .replace(/<[^>]+>/g, " ")
                             .replace(/\s+/g, " ")
                             .trim();
          if (cleaned.length < 200) {
            return {
              ok: false,
              output: `Fetched ${url} but it contains (almost) no readable text — it is likely a JS-only app or an error shell. Do NOT retry this URL — use web_search on the topic instead.`,
            };
          }
          return {
            ok: true,
            output: cleaned.length > 15000
              ? `${cleaned.slice(0, 15000)}\n... [truncated for context]`
              : cleaned
          };
        } catch (e) {
          return { ok: false, output: `Failed to fetch ${url}: ${e instanceof Error ? e.message : String(e)}` };
        }
      }
      case "analyze_project_structure": {
        if (!workspaceRoot) return { ok: false, output: "No workspace root open. Cannot analyze project structure." };
        try {
          // Deep analysis: list the root, then look for common project markers
          const entries = await invoke<FsEntry[]>("fs_list_dir", { path: workspaceRoot });
          const markers = {
            packageJson: entries.find(e => e.name === "package.json"),
            cargoToml: entries.find(e => e.name === "Cargo.toml"),
            pyProject: entries.find(e => e.name === "pyproject.toml"),
            goMod: entries.find(e => e.name === "go.mod"),
            readme: entries.find(e => e.name.toLowerCase().startsWith("readme")),
          };
          
          let summary = `Project Analysis for: ${workspaceRoot}\n`;
          summary += `Total Top-level entries: ${entries.length}\n`;
          summary += `Detected project type: ${markers.packageJson ? "Node.js/TS" : markers.cargoToml ? "Rust" : markers.pyProject ? "Python" : markers.goMod ? "Go" : "Unknown"}\n`;
          summary += `Key files found: ${Object.entries(markers).filter(([, v]) => v !== undefined).map(([k]) => k).join(", ")}\n`;
          summary += `\nDirectory map:\n${entries.map(e => `${e.is_dir ? "📁" : "📄"} ${e.name}`).join("\n")}`;
          
          return { ok: true, output: summary };
        } catch (e) {
          return { ok: false, output: `Analysis failed: ${e instanceof Error ? e.message : String(e)}` };
        }
      }
      case "gmail_search": {
        try {
          const query = String(args.query ?? "in:inbox").trim() || "in:inbox";
          const max =
            typeof args.max_results === "number"
              ? Math.round(args.max_results)
              : typeof args.maxResults === "number"
                ? Math.round(args.maxResults)
                : 10;
          const msgs = await gmailSearch(query, max);
          if (msgs.length === 0) {
            return { ok: true, output: `No Gmail messages match "${query}". Try a broader query or check the spelling.` };
          }
          const out = msgs
            .map(
              (m, i) =>
                `${i + 1}. id=${m.uid}\n   From: ${m.from}\n   Subject: ${m.subject}\n   Date: ${m.date}\n   ${m.snippet}`
            )
            .join("\n\n");
          return {
            ok: true,
            output:
              out.length > 12000
                ? `${out.slice(0, 12000)}\n... [truncated]`
                : out,
          };
        } catch (e) {
          return { ok: false, output: `Gmail search failed: ${e instanceof Error ? e.message : String(e)}` };
        }
      }
      case "gmail_read": {
        try {
          const m = await gmailRead(String(args.id ?? ""));
          const body = m.body || "(empty body)";
          const out =
            `From: ${m.from}\nTo: ${m.to}\nSubject: ${m.subject}\nDate: ${m.date}\n\n` +
            (body.length > 15000 ? `${body.slice(0, 15000)}\n... [truncated for context]` : body);
          return { ok: true, output: out };
        } catch (e) {
          return { ok: false, output: `Gmail read failed: ${e instanceof Error ? e.message : String(e)}` };
        }
      }
      case "gmail_send": {
        try {
          const id = await gmailSend(
            String(args.to ?? ""),
            String(args.subject ?? ""),
            String(args.body ?? "")
          );
          return { ok: true, output: `Email sent (Gmail id ${id}).` };
        } catch (e) {
          return { ok: false, output: `Gmail send failed: ${e instanceof Error ? e.message : String(e)}` };
        }
      }
      case "spotify_search": {
        try {
          const query = String(args.query ?? "").trim();
          if (!query) {
            return { ok: false, output: 'spotify_search needs a query, e.g. {"query": "Bohemian Rhapsody"}.' };
          }
          const limit =
            typeof args.limit === "number"
              ? Math.round(args.limit)
              : typeof args.max_results === "number"
                ? Math.round(args.max_results)
                : 5;
          const tracks = await spotifySearch(query, limit);
          if (tracks.length === 0) {
            return { ok: true, output: `No Spotify tracks match "${query}". Try different keywords.` };
          }
          const out = tracks
            .map(
              (t, i) =>
                `${i + 1}. ${t.name} — ${t.artists}${t.album ? ` [${t.album}]` : ""} (${Math.round(t.durationMs / 1000)}s)\n   uri=${t.uri}`
            )
            .join("\n");
          return { ok: true, output: out };
        } catch (e) {
          return { ok: false, output: `Spotify search failed: ${e instanceof Error ? e.message : String(e)}` };
        }
      }
      case "spotify_now_playing": {
        try {
          const np = await spotifyNowPlaying();
          if (!np.track) {
            return {
              ok: true,
              output: np.deviceName
                ? `Nothing is playing. Active device: ${np.deviceName}.`
                : "Nothing is playing and no active Spotify device was reported. Start Spotify on a device first.",
            };
          }
          const pos = `${Math.floor(np.progressMs / 60000)}:${String(Math.floor((np.progressMs % 60000) / 1000)).padStart(2, "0")}`;
          const dev = np.deviceName ? ` on device "${np.deviceName}"` : "";
          const vol = np.volumePercent !== null ? `, volume ${np.volumePercent}%` : "";
          return {
            ok: true,
            output: `${np.isPlaying ? "Playing" : "Paused"}: ${np.track.name} — ${np.track.artists}${dev} at ${pos}${vol}`,
          };
        } catch (e) {
          return { ok: false, output: `Spotify now-playing failed: ${e instanceof Error ? e.message : String(e)}` };
        }
      }
      case "spotify_playback": {
        try {
          const action = String(args.action ?? "").trim().toLowerCase();
          if (action !== "play" && action !== "pause" && action !== "next" && action !== "previous" && action !== "volume") {
            return {
              ok: false,
              output: 'Unknown spotify_playback action. Use one of: play, pause, next, previous, volume.',
            };
          }
          const urisArg = String(args.uris ?? "").trim();
          const uris = urisArg
            ? urisArg.split(",").map((u) => u.trim()).filter(Boolean)
            : undefined;
          const volumePercent =
            typeof args.volume_percent === "number"
              ? Math.round(args.volume_percent)
              : typeof args.volume === "number"
                ? Math.round(args.volume)
                : undefined;
          if (action === "volume" && volumePercent === undefined) {
            return { ok: false, output: "volume action needs volume_percent (0-100)." };
          }
          await spotifyPlayback(action as SpotifyPlaybackAction, { uris, volumePercent });
          if (action === "play" && uris?.length) {
            return { ok: true, output: `Playing ${uris.length} track(s): ${uris.join(", ")}` };
          }
          return {
            ok: true,
            output:
              action === "volume"
                ? `Volume set to ${volumePercent}%.`
                : `Playback action "${action}" sent.`,
          };
        } catch (e) {
          return { ok: false, output: `Spotify playback failed: ${e instanceof Error ? e.message : String(e)}` };
        }
      }
      case "spotify_queue": {
        try {
          const uri = String(args.uri ?? "").trim();
          if (!uri) {
            return { ok: false, output: "spotify_queue needs a track URI from spotify_search." };
          }
          await spotifyQueueTrack(uri);
          return { ok: true, output: `Queued ${uri}.` };
        } catch (e) {
          return { ok: false, output: `Spotify queue failed: ${e instanceof Error ? e.message : String(e)}` };
        }
      }
      case "github_repos": {
        try {
          const repos = await githubRepos();
          return { ok: true, output: repos.length ? repos.map(r => `${r.full_name}${r.private ? " (private)" : ""}${r.description ? ` — ${r.description}` : ""}\n   ${r.html_url}`).join("\n") : "No repositories found." };
        } catch (e) { return { ok: false, output: `GitHub repositories failed: ${e instanceof Error ? e.message : String(e)}` }; }
      }
      case "github_issues": {
        try {
          const owner = String(args.owner ?? "").trim(), repo = String(args.repo ?? "").trim();
          if (!owner || !repo) return { ok: false, output: "github_issues needs owner and repo." };
          const issues = await githubIssues(owner, repo, String(args.state ?? "open"));
          return { ok: true, output: issues.length ? issues.map(i => `#${i.number} ${i.title} — ${i.state}, @${i.user.login}\n   ${i.html_url}`).join("\n") : "No matching issues." };
        } catch (e) { return { ok: false, output: `GitHub issues failed: ${e instanceof Error ? e.message : String(e)}` }; }
      }
      case "github_create_issue": {
        try {
          const issue = await githubCreateIssue(String(args.owner ?? ""), String(args.repo ?? ""), String(args.title ?? ""), String(args.body ?? ""));
          return { ok: true, output: `Created GitHub issue #${issue.number}: ${issue.html_url}` };
        } catch (e) { return { ok: false, output: `GitHub issue creation failed: ${e instanceof Error ? e.message : String(e)}` }; }
      }
      case "higgsfield_generate_image": {
        if (!hasHiggsfieldClientConfig()) return higgsfieldNotConnected();
        const prompt = String(args.prompt ?? "").trim();
        if (!prompt) return { ok: false, output: "A prompt is required." };
        try {
          const params: Record<string, unknown> = { prompt };
          if (typeof args.aspect_ratio === "string" && args.aspect_ratio) params.aspect_ratio = args.aspect_ratio;
          if (args.resolution === "2K" || args.resolution === "4K") params.resolution = args.resolution;
          const n = Math.round(Number(args.num_images) || 1);
          if (n > 1) params.num_images = Math.min(4, n);
          const submitted = await submitGeneration("soul", params);
          const waitMs = Math.max(0, Math.min(600, Math.round(Number(args.wait_secs) || 180))) * 1000;
          const job = waitMs > 0 ? await waitForJob(submitted.requestId, { timeoutMs: waitMs }) : submitted;
          return await finishHiggsfieldJob(job);
        } catch (e) {
          return { ok: false, output: `Higgsfield image generation failed: ${e instanceof Error ? e.message : String(e)}` };
        }
      }
      case "higgsfield_generate_video": {
        if (!hasHiggsfieldClientConfig()) return higgsfieldNotConnected();
        const prompt = String(args.prompt ?? "").trim();
        if (!prompt) return { ok: false, output: "A prompt is required." };
        const imageUrl = typeof args.image_url === "string" ? args.image_url.trim() : "";
        let model: HiggsfieldModelId =
          args.model === "kling-pro-i2v" || args.model === "kling-std-i2v" || args.model === "kling-pro-t2v"
            ? args.model
            : imageUrl
              ? "kling-pro-i2v"
              : "kling-pro-t2v";
        if (imageUrl && model === "kling-pro-t2v") model = "kling-pro-i2v";
        if (model.endsWith("-i2v") && !imageUrl) {
          return { ok: false, output: `Model ${model} is image-to-video and needs image_url (a public http(s) image URL). Pass image_url, or use model "kling-pro-t2v" for text-to-video.` };
        }
        if (imageUrl && !/^https?:\/\//i.test(imageUrl) && !imageUrl.startsWith("data:")) {
          return { ok: false, output: "image_url must be a public http(s) URL (Higgsfield fetches it server-side; local file paths do not work). Host the image or use text-to-video." };
        }
        try {
          const params: Record<string, unknown> = { prompt };
          if (imageUrl) params.image_url = imageUrl;
          if (args.duration === 5 || args.duration === 10) params.duration = args.duration;
          if (typeof args.negative_prompt === "string" && args.negative_prompt.trim()) {
            params.negative_prompt = args.negative_prompt.trim();
          }
          const submitted = await submitGeneration(model, params);
          const waitMs = Math.max(0, Math.min(900, Math.round(Number(args.wait_secs) || 300))) * 1000;
          const job = waitMs > 0 ? await waitForJob(submitted.requestId, { timeoutMs: waitMs }) : submitted;
          return await finishHiggsfieldJob(job);
        } catch (e) {
          return { ok: false, output: `Higgsfield video generation failed: ${e instanceof Error ? e.message : String(e)}` };
        }
      }
      case "higgsfield_job_status": {
        if (!hasHiggsfieldClientConfig()) return higgsfieldNotConnected();
        const requestId = String(args.request_id ?? "").trim();
        if (!requestId) return { ok: false, output: "request_id is required." };
        try {
          const waitMs = Math.max(0, Math.min(600, Math.round(Number(args.wait_secs) || 0))) * 1000;
          const job =
            waitMs > 0 ? await waitForJob(requestId, { timeoutMs: waitMs }) : await jobStatus(requestId);
          return await finishHiggsfieldJob(job);
        } catch (e) {
          return { ok: false, output: `Higgsfield job check failed: ${e instanceof Error ? e.message : String(e)}` };
        }
      }
      case "media_probe": {
        const path = String(args.path ?? "").trim();
        if (!path) return { ok: false, output: "A media file path is required." };
        const resolved = resolveFsPath(path, workspaceRoot);
        try {
          const res = await runShell(
            `ffprobe -v error -show_entries format=duration,size,bit_rate:stream=codec_type,codec_name,width,height,r_avg_frame_rate -of json ${shQuote(resolved)}`,
            30,
          );
          if (ffmpegMissing(res)) {
            return { ok: false, output: "ffprobe/ffmpeg is not installed on this machine. Install it (e.g. `sudo apt install ffmpeg`) to use the media tools." };
          }
          if (res.exitCode !== 0) {
            return { ok: false, output: `Probe failed for ${resolved}:\n${(res.stderr || res.stdout).slice(0, 2000)}` };
          }
          let parsed: { format?: { duration?: string; size?: string; bit_rate?: string }; streams?: Array<Record<string, unknown>> } = {};
          try {
            parsed = JSON.parse(res.stdout) as typeof parsed;
          } catch {
            return { ok: true, output: res.stdout.slice(0, 4000), data: { path: resolved } };
          }
          const lines: string[] = [`File: ${resolved}`];
          const f = parsed.format ?? {};
          if (f.duration) lines.push(`Duration: ${Number(f.duration).toFixed(2)}s`);
          if (f.size) lines.push(`Size: ${f.size} bytes`);
          if (f.bit_rate) lines.push(`Bitrate: ${f.bit_rate} bps`);
          for (const s of parsed.streams ?? []) {
            const dims = s.width && s.height ? ` ${s.width}x${s.height}` : "";
            const fps = typeof s.r_avg_frame_rate === "string" && s.r_avg_frame_rate !== "0/0" ? ` @${s.r_avg_frame_rate}fps` : "";
            lines.push(`Stream: ${String(s.codec_type ?? "?")} ${String(s.codec_name ?? "?")}${dims}${fps}`);
          }
          return { ok: true, output: lines.join("\n"), data: { path: resolved, ...(parsed as object) } };
        } catch (e) {
          return { ok: false, output: `Probe failed: ${e instanceof Error ? e.message : String(e)}` };
        }
      }
      case "media_frame": {
        const path = String(args.path ?? "").trim();
        if (!path) return { ok: false, output: "A video file path is required." };
        const resolved = resolveFsPath(path, workspaceRoot);
        const at = Math.max(0, Number(args.at_secs) || 0);
        const dir = resolved.includes("/") ? resolved.slice(0, resolved.lastIndexOf("/")) : ".";
        const stem = (resolved.split(/[\\/]/).pop() ?? "video").replace(/\.[^.]+$/, "");
        const out =
          typeof args.out === "string" && args.out.trim()
            ? resolveFsPath(args.out.trim(), workspaceRoot)
            : `${dir}/${stem}-frame-${String(at).replace(".", "_")}s.jpg`;
        try {
          const res = await runShell(
            `ffmpeg -y -v error -ss ${at} -i ${shQuote(resolved)} -frames:v 1 -q:v 2 ${shQuote(out)}`,
            60,
          );
          if (ffmpegMissing(res)) {
            return { ok: false, output: "ffmpeg is not installed on this machine. Install it (e.g. `sudo apt install ffmpeg`) to use the media tools." };
          }
          if (res.exitCode !== 0) {
            return { ok: false, output: `Frame extraction failed:\n${(res.stderr || res.stdout).slice(0, 2000)}` };
          }
          let images: string[] | undefined;
          if (!noVision) {
            const dataUrl = await invoke<string>("fs_read_file_base64", { path: out }).catch(() => null);
            if (dataUrl) images = [dataUrl];
          }
          return {
            ok: true,
            output: `Frame at ${at}s saved to ${out} — ${noVision ? "(image not shown: this model cannot process images)" : "returned as the image in this result."}`,
            data: { frame: { path: out, atSecs: at } },
            images,
          };
        } catch (e) {
          return { ok: false, output: `Frame extraction failed: ${e instanceof Error ? e.message : String(e)}` };
        }
      }
      case "media_trim": {
        const path = String(args.path ?? "").trim();
        if (!path) return { ok: false, output: "A media file path is required." };
        const resolved = resolveFsPath(path, workspaceRoot);
        const start = Math.max(0, Number(args.start_secs) || 0);
        const durRaw = Number(args.duration_secs);
        const dur = Number.isFinite(durRaw) && durRaw > 0 ? durRaw : null;
        const out =
          typeof args.out === "string" && args.out.trim()
            ? resolveFsPath(args.out.trim(), workspaceRoot)
            : resolved.replace(/(\.[^.]+)$/, ".trimmed$1");
        try {
          const seek = start > 0 ? `-ss ${start} ` : "";
          const len = dur ? `-t ${dur} ` : "";
          const res = await runShell(
            `ffmpeg -y -v error ${seek}-i ${shQuote(resolved)} ${len}-c:v libx264 -preset veryfast -crf 20 -c:a aac ${shQuote(out)}`,
            600,
          );
          if (ffmpegMissing(res)) {
            return { ok: false, output: "ffmpeg is not installed on this machine. Install it (e.g. `sudo apt install ffmpeg`) to use the media tools." };
          }
          if (res.exitCode !== 0) {
            return { ok: false, output: `Trim failed:\n${(res.stderr || res.stdout).slice(0, 2000)}` };
          }
          return {
            ok: true,
            output: `Trimmed ${start}s${dur ? ` + ${dur}s` : " → end"} from ${resolved} → ${out}`,
            data: { trimmed: { from: resolved, to: out, startSecs: start, durationSecs: dur } },
          };
        } catch (e) {
          return { ok: false, output: `Trim failed: ${e instanceof Error ? e.message : String(e)}` };
        }
      }
      case "media_convert": {
        const path = String(args.path ?? "").trim();
        if (!path) return { ok: false, output: "A media file path is required." };
        const format = String(args.format ?? "").toLowerCase();
        if (!["gif", "mp4", "webm", "mp3"].includes(format)) {
          return { ok: false, output: 'format must be one of "gif", "mp4", "webm", "mp3".' };
        }
        const resolved = resolveFsPath(path, workspaceRoot);
        const widthRaw = Math.round(Number(args.width) || 0);
        const width = widthRaw >= 16 && widthRaw <= 7680 ? widthRaw : null;
        const out =
          typeof args.out === "string" && args.out.trim()
            ? resolveFsPath(args.out.trim(), workspaceRoot)
            : resolved.replace(/\.[^.]+$/, `.${format}`);
        const scale = width ? `scale=${width}:-2` : format === "gif" ? "scale=480:-1" : null;
        const vf = format === "gif" ? `fps=15${scale ? `,${scale}` : ""}` : scale;
        const argsByFormat: Record<string, string> = {
          gif: `-vf ${shQuote(vf ?? "fps=15")} -loop 0`,
          mp4: `${vf ? `-vf ${shQuote(vf)} ` : ""}-c:v libx264 -preset veryfast -crf 20 -c:a aac -movflags +faststart`,
          webm: `${vf ? `-vf ${shQuote(vf)} ` : ""}-c:v libvpx-vp9 -b:v 0 -crf 32 -c:a libopus`,
          mp3: `-vn -c:a libmp3lame -q:a 2`,
        };
        try {
          const res = await runShell(
            `ffmpeg -y -v error -i ${shQuote(resolved)} ${argsByFormat[format]} ${shQuote(out)}`,
            900,
          );
          if (ffmpegMissing(res)) {
            return { ok: false, output: "ffmpeg is not installed on this machine. Install it (e.g. `sudo apt install ffmpeg`) to use the media tools." };
          }
          if (res.exitCode !== 0) {
            return { ok: false, output: `Conversion failed:\n${(res.stderr || res.stdout).slice(0, 2000)}` };
          }
          return {
            ok: true,
            output: `Converted ${resolved} → ${out} (${format.toUpperCase()}${width ? `, width ${width}` : ""})`,
            data: { converted: { from: resolved, to: out, format, width } },
          };
        } catch (e) {
          return { ok: false, output: `Conversion failed: ${e instanceof Error ? e.message : String(e)}` };
        }
      }
      case "media_editor_open": {
        const path = String(args.path ?? "").trim();
        if (!path) return { ok: false, output: "A media file path is required." };
        const resolved = resolveFsPath(path, workspaceRoot);
        requestOpenMediaEditor(resolved);
        let api = getMediaEditorApi();
        for (let i = 0; i < 25 && !(api && api.getState()); i++) {
          await new Promise((r) => setTimeout(r, 200));
          api = getMediaEditorApi();
        }
        const state = api?.getState() ?? null;
        if (!api || !state) {
          return {
            ok: false,
            output: `The media editor did not open ${resolved}. The editor view may be unavailable in this environment, or the file failed to load — ask the user to check the Media tab for the error shown there.`,
          };
        }
        const shot = !noVision ? await api.snapshotDataUrl().catch(() => null) : null;
        return {
          ok: true,
          output: `Opened in the media editor: ${resolved}\n${summarizeMediaState(state)}\nCall media_editor_snapshot to see it, media_editor_apply to edit.`,
          data: { mediaEditor: state },
          images: shot ? [shot] : undefined,
        };
      }
      case "media_editor_snapshot": {
        const api = getMediaEditorApi();
        const state = api?.getState() ?? null;
        if (!api || !state) {
          return { ok: false, output: "No media is open in the editor. Call media_editor_open(path) first." };
        }
        const shot = !noVision ? await api.snapshotDataUrl().catch(() => null) : null;
        const stateJson = JSON.stringify(state);
        return {
          ok: true,
          output: `Media editor state:\n${summarizeMediaState(state)}\n${stateJson.length > 6000 ? `${stateJson.slice(0, 6000)}…[truncated]` : stateJson}`,
          data: { mediaEditor: state },
          images: shot ? [shot] : undefined,
        };
      }
      case "media_editor_apply": {
        const api = getMediaEditorApi();
        if (!api || !api.getState()) {
          return { ok: false, output: "No media is open in the editor. Call media_editor_open(path) first." };
        }
        const num = (v: unknown): number | undefined =>
          typeof v === "number" && Number.isFinite(v) ? v : undefined;
        const nested = (args.adjustments && typeof args.adjustments === "object" ? args.adjustments : {}) as Record<
          string,
          unknown
        >;
        const adj = (key: string) => num(args[key]) ?? num(nested[key]);
        const ops: MediaEditorOps = {};
        const adjustments: Record<string, number> = {};
        for (const k of ["brightness", "contrast", "saturation", "blur", "grayscale", "hue", "sepia", "invert"]) {
          const v = adj(k);
          if (v !== undefined) adjustments[k] = v;
        }
        if (Object.keys(adjustments).length) ops.adjustments = adjustments as MediaEditorOps["adjustments"];
        if (num(args.rotation) !== undefined) ops.rotation = num(args.rotation);
        if (typeof args.flip_h === "boolean") ops.flipH = args.flip_h;
        if (typeof args.flip_v === "boolean") ops.flipV = args.flip_v;
        if (args.crop === null) ops.crop = null;
        else if (args.crop && typeof args.crop === "object") {
          const c = args.crop as Record<string, unknown>;
          ops.crop = {
            x: num(c.x) ?? 0,
            y: num(c.y) ?? 0,
            width: num(c.width) ?? 1,
            height: num(c.height) ?? 1,
          };
        }
        if (args.resize_width === null) ops.resizeWidth = null;
        else if (num(args.resize_width) !== undefined) ops.resizeWidth = num(args.resize_width);
        if (args.add_text && typeof args.add_text === "object") {
          const t = args.add_text as Record<string, unknown>;
          ops.addText = {
            text: String(t.text ?? ""),
            x: num(t.x) ?? 0.5,
            y: num(t.y) ?? 0.5,
            size: num(t.size) ?? 0.06,
            color: typeof t.color === "string" ? t.color : "#ffffff",
          };
        }
        if (args.add_stroke && typeof args.add_stroke === "object") {
          const s = args.add_stroke as Record<string, unknown>;
          const pts = Array.isArray(s.points)
            ? s.points
                .filter((p): p is Record<string, unknown> => !!p && typeof p === "object")
                .map((p) => ({ x: num(p.x) ?? 0, y: num(p.y) ?? 0 }))
            : [];
          if (pts.length) {
            ops.addStroke = {
              color: typeof s.color === "string" ? s.color : "#ff3b30",
              size: num(s.size) ?? 0.012,
              points: pts,
              erase: s.erase === true,
              opacity: num(s.opacity),
            };
          }
        }
        if (args.clear_strokes === true) ops.clearStrokes = true;
        if (args.clear_texts === true) ops.clearTexts = true;
        if (args.reset === true) ops.reset = true;
        if (args.undo === true) ops.undo = true;
        if (num(args.trim_start_secs) !== undefined) ops.trimStartSecs = num(args.trim_start_secs);
        if (num(args.trim_end_secs) !== undefined) ops.trimEndSecs = num(args.trim_end_secs);
        if (num(args.seek_secs) !== undefined) ops.seekSecs = num(args.seek_secs);
        if (num(args.vignette) !== undefined) ops.vignette = num(args.vignette);
        for (const [argName, opName] of [
          ["exposure", "exposure"],
          ["temperature", "temperature"],
          ["tint", "tint"],
          ["sharpen", "sharpen"],
          ["border_width", "borderWidth"],
          ["corner_radius", "cornerRadius"],
          ["fade_in_secs", "fadeInSecs"],
          ["fade_out_secs", "fadeOutSecs"],
          ["export_crf", "exportCrf"],
        ] as const) {
          const v = num(args[argName]);
          if (v !== undefined) ops[opName] = v;
        }
        if (typeof args.border_color === "string") ops.borderColor = args.border_color;
        if (args.export_height === null) ops.exportHeight = null;
        else if (num(args.export_height) !== undefined) ops.exportHeight = num(args.export_height);
        if (typeof args.reverse === "boolean") ops.reverse = args.reverse;
        if (typeof args.mute_audio === "boolean") ops.muteAudio = args.mute_audio;
        for (const [argName, opName] of [
          ["denoise", "denoise"],
          ["deinterlace", "deinterlace"],
          ["stabilize", "stabilize"],
          ["normalize_audio", "normalizeAudio"],
          ["boomerang", "boomerang"],
        ] as const) {
          if (typeof args[argName] === "boolean") ops[opName] = args[argName] as boolean;
        }
        if (num(args.audio_volume_db) !== undefined) ops.audioVolumeDb = num(args.audio_volume_db);
        if (num(args.loop_count) !== undefined) ops.loopCount = Math.round(num(args.loop_count) as number);
        if (args.export_storyboard === true) ops.exportStoryboard = true;
        if (args.video_crop === null) ops.videoCrop = null;
        else if (args.video_crop && typeof args.video_crop === "object") {
          const c = args.video_crop as Record<string, unknown>;
          ops.videoCrop = {
            x: num(c.x) ?? 0,
            y: num(c.y) ?? 0,
            width: num(c.width) ?? 1,
            height: num(c.height) ?? 1,
          };
        }
        if (args.clear_shapes === true) ops.clearShapes = true;
        if (args.clear_redactions === true) ops.clearRedactions = true;
        if (num(args.delete_text_index) !== undefined) ops.deleteTextIndex = Math.round(num(args.delete_text_index) as number);
        if (num(args.delete_shape_index) !== undefined) ops.deleteShapeIndex = Math.round(num(args.delete_shape_index) as number);
        if (args.add_shape && typeof args.add_shape === "object") {
          const s = args.add_shape as Record<string, unknown>;
          const type = s.type === "rect" || s.type === "ellipse" || s.type === "line" || s.type === "arrow" ? s.type : "rect";
          ops.addShape = {
            type,
            color: typeof s.color === "string" ? s.color : "#ff3b30",
            size: num(s.size) ?? 0.006,
            filled: s.filled === true,
            x1: num(s.x1) ?? 0.3,
            y1: num(s.y1) ?? 0.3,
            x2: num(s.x2) ?? 0.7,
            y2: num(s.y2) ?? 0.7,
          };
        }
        if (args.add_redaction && typeof args.add_redaction === "object") {
          const r = args.add_redaction as Record<string, unknown>;
          ops.addRedaction = {
            x: num(r.x) ?? 0.35,
            y: num(r.y) ?? 0.35,
            width: num(r.width) ?? 0.3,
            height: num(r.height) ?? 0.3,
            block: num(r.block) ?? 14,
          };
        }
        if (typeof args.loop === "boolean") ops.loop = args.loop;
        if (num(args.volume) !== undefined) ops.volume = num(args.volume);
        if (args.offset && typeof args.offset === "object") {
          const o = args.offset as Record<string, unknown>;
          ops.offset = { x: num(o.x) ?? 0, y: num(o.y) ?? 0 };
        }
        if (args.extract_frame === true) ops.extractFrame = true;
        if (num(args.export_speed) !== undefined) ops.exportSpeed = num(args.export_speed);
        if (typeof args.caption_text === "string") ops.captionText = args.caption_text;
        if (typeof args.caption_enabled === "boolean") ops.captionEnabled = args.caption_enabled;
        if (args.export_file === true) ops.exportFile = true;
        try {
          const { state, exportedPath } = await api.applyOps(ops);
          const shot = !noVision ? await api.snapshotDataUrl().catch(() => null) : null;
          return {
            ok: true,
            output:
              `Applied to the media editor.\nNew state: ${summarizeMediaState(state)}` +
              (exportedPath ? `\nExported to: ${exportedPath}` : "") +
              "\nVerify the result in the attached snapshot before continuing; if it looks wrong, adjust or undo.",
            data: { mediaEditor: state, exportedPath },
            images: shot ? [shot] : undefined,
          };
        } catch (e) {
          return { ok: false, output: `Media editor apply failed: ${e instanceof Error ? e.message : String(e)}` };
        }
      }
      case "media_ai_edit": {
        if (!editor?.aiEditImage) {
          return { ok: false, output: "AI media editing is unavailable in this environment." };
        }
        const prompt = String(args.prompt ?? "").trim();
        if (!prompt) return { ok: false, output: "A prompt describing the edit is required." };
        try {
          const model = typeof args.model === "string" && args.model.trim() ? args.model.trim() : undefined;
          const saved = await editor.aiEditImage(prompt, model);
          return {
            ok: true,
            output: `AI edit done. Saved to: ${saved}\nIt is now open in the Media Editor — use media_editor_snapshot to inspect the result, then media_editor_apply for further local tweaks.`,
            data: { aiEdit: { path: saved, prompt } },
          };
        } catch (e) {
          return { ok: false, output: `AI edit failed: ${e instanceof Error ? e.message : String(e)}` };
        }
      }
      case "media_generate": {
        if (!editor?.generateMedia) {
          return { ok: false, output: "Media generation is unavailable in this environment." };
        }
        const kind = args.kind === "video" ? "video" : "image";
        const prompt = String(args.prompt ?? "").trim();
        if (!prompt) return { ok: false, output: "A prompt is required." };
        try {
          const result = await editor.generateMedia({
            kind,
            prompt,
            model: typeof args.model === "string" && args.model.trim() ? args.model.trim() : undefined,
            imageUrl: typeof args.image_url === "string" && args.image_url.trim() ? args.image_url.trim() : undefined,
            duration: typeof args.duration === "number" ? args.duration : undefined,
          });
          const lines = [result.note ?? `${kind === "image" ? "Image" : "Video"} generated.`];
          if (result.path) lines.push(`Saved to: ${result.path}`);
          lines.push("It is open in the Media Editor now; use media_editor_snapshot/apply to continue editing it.");
          return {
            ok: true,
            output: lines.join("\n"),
            data: { generated: { kind, path: result.path } },
            images: result.dataUrl && !noVision ? [result.dataUrl] : undefined,
          };
        } catch (e) {
          return { ok: false, output: `Generation failed: ${e instanceof Error ? e.message : String(e)}` };
        }
      }
      case "desktop_show_viewer": {
        const display = typeof args.display === "string" && args.display.trim() ? args.display.trim() : undefined;
        try {
          await invoke("open_desktop_window", display ? { id: display } : {});
          return {
            ok: true,
            output: display
              ? `Live desktop viewer opened and focused on ${display}. The user can watch (and optionally take control) there.`
              : "Live desktop viewer window opened. The user can watch the agents' virtual desktops there (and optionally take control).",
          };
        } catch (e) {
          return {
            ok: false,
            output: `Could not open the desktop viewer window: ${e instanceof Error ? e.message : String(e)}. It is only available in the desktop app.`,
          };
        }
      }
      case "computer_info": {
        type DesktopInfo = {
          backend?: string;
          screen?: { x: number; y: number; width: number; height: number };
          displays?: Array<{
            index: number;
            label: string;
            bounds: { x: number; y: number; width: number; height: number };
            primary?: boolean;
          }>;
          pointer?: { x: number; y: number };
          notes?: string;
          error?: string;
        };
        try {
          const info = await computerInvoke<DesktopInfo>("computer_info");
          const lines: string[] = [];
          if (info.screen) {
            lines.push(
              `Screen: ${info.screen.width}x${info.screen.height} at (${info.screen.x},${info.screen.y}).`
            );
          }
          if (info.displays?.length) {
            lines.push(
              `Displays: ${info.displays
                .map(
                  (d) =>
                    `#${d.index} "${d.label}" ${d.bounds.width}x${d.bounds.height} at (${d.bounds.x},${d.bounds.y})${d.primary ? " primary" : ""}`
                )
                .join("; ")}`
            );
          }
          if (info.pointer) {
            lines.push(`Pointer: (${info.pointer.x},${info.pointer.y}).`);
          }
          lines.push(`Input backend: ${info.backend ?? "unknown"}.`);
          if (info.notes) lines.push(info.notes);
          if (info.error) lines.push(`Input error: ${info.error}`);
          return { ok: true, output: lines.join("\n"), data: info };
        } catch (e) {
          return {
            ok: false,
            output: `Desktop info failed: ${e instanceof Error ? e.message : String(e)}`,
          };
        }
      }
      case "computer_screenshot": {
        type Shot = {
          path: string;
          width: number;
          height: number;
          mime: string;
          dataUrl?: string;
          thumbUrl?: string;
          display?: { index: number; label: string; bounds: { x: number; y: number; width: number; height: number } };
          pointer?: { x: number; y: number };
          note?: string;
        };
        try {
          const shot = await computerInvoke<Shot>("computer_screenshot", {
            display: typeof args.display === "number" ? args.display : undefined,
            path:
              typeof args.path === "string" && args.path.trim()
                ? resolveFsPath(args.path, workspaceRoot)
                : undefined,
            maxWidth: typeof args.max_width === "number" ? args.max_width : undefined,
            format: args.format === "png" ? "png" : "jpeg",
          });
          const bounds = shot.display?.bounds;
          // Burn the real-coordinate grid + pointer marker into the image the
          // model receives (the saved file stays clean). This is the main
          // defence against clicking image pixels as if they were screen
          // pixels on a downscaled screenshot.
          const modelImage =
            shot.dataUrl && !noVision && bounds
              ? await annotateScreenshot(shot.dataUrl, {
                  screenWidth: bounds.width,
                  screenHeight: bounds.height,
                  originX: bounds.x,
                  originY: bounds.y,
                  pointer: shot.pointer ?? null,
                })
              : shot.dataUrl;
          const lines = [
            shot.note ?? `Screenshot saved to ${shot.path}.`,
            `Image: ${shot.width}x${shot.height} ${shot.mime}.`,
          ];
          if (shot.display && bounds) {
            const scaleX = bounds.width / Math.max(1, shot.width);
            const scaleY = bounds.height / Math.max(1, shot.height);
            lines.push(
              `Display #${shot.display.index} "${shot.display.label}": real screen area is ${bounds.width}x${bounds.height} at origin (${bounds.x},${bounds.y}).`,
              `Coordinate mapping: screen x = ${bounds.x} + imageX * ${scaleX.toFixed(3)}, ` +
                `screen y = ${bounds.y} + imageY * ${scaleY.toFixed(3)}.`,
            );
            if (Math.abs(scaleX - 1) > 0.01 || Math.abs(scaleY - 1) > 0.01) {
              lines.push(
                "WARNING: this image is downscaled. Clicking the image pixel numbers directly will land in the wrong place — always apply the mapping above (or read the red grid labels, which are already in real screen coordinates).",
              );
            }
            if (shot.pointer) {
              lines.push(
                `Pointer is at screen (${shot.pointer.x},${shot.pointer.y}) — the cyan marker in the image.`,
              );
            }
          }
          if (!noVision && modelImage && modelImage !== shot.dataUrl) {
            lines.push(
              "The image has a red grid overlaid whose labels are REAL screen coordinates (gridlines every "
                + "step shown), plus a cyan marker at the current pointer. Read your target's coordinates off the grid; " +
                "between gridlines, interpolate. Move first (computer_move), take another screenshot to check the cyan " +
                "marker sits on the target, then click with computer_click and NO x/y.",
            );
          }
          if (noVision && shot.dataUrl) {
            lines.push(
              "(Image omitted: this model cannot process images — you CANNOT see this screenshot, and the coordinate mapping above is useless to you without vision. Do NOT move/click by guessed coordinates (those tools will refuse). " +
                "Use computer_close_app(name) to close the other app, computer_open_app to launch it, or computer_key for non-closing shortcuts. The saved path above is for the user/other tools.)"
            );
          }
          // Show the user the same annotated image the model received: the
          // activity thumbnail carries the grid + pointer marker.
          const displayThumb =
            !noVision && modelImage && modelImage !== shot.dataUrl
              ? ((await thumbnailOf(modelImage)) ?? shot.thumbUrl)
              : shot.thumbUrl;
          return {
            ok: true,
            output: lines.join("\n"),
            data: {
              screenshot: {
                path: shot.path,
                width: shot.width,
                height: shot.height,
                mime: shot.mime,
                display: shot.display,
                pointer: shot.pointer,
                thumbUrl: displayThumb,
              },
            },
            images: shot.dataUrl && !noVision ? [modelImage ?? shot.dataUrl] : undefined,
          };
        } catch (e) {
          return {
            ok: false,
            output: `Screenshot failed: ${e instanceof Error ? e.message : String(e)}`,
          };
        }
      }
      case "computer_move": {
        if (noVision) return blindClickRefusal;
        try {
          const result = await computerInvoke<{ pointer: { x: number; y: number } }>("computer_move", {
            x: args.x,
            y: args.y,
          });
          return {
            ok: true,
            output:
              `Pointer moved to (${result.pointer.x},${result.pointer.y}). ` +
              "Before clicking, take a computer_screenshot: the cyan marker shows where the pointer is — " +
              "if it is not on the intended target, move again using the screenshot's coordinate mapping. " +
              "Click with computer_click and no x/y so it clicks exactly here.",
            data: result,
          };
        } catch (e) {
          return { ok: false, output: `Pointer move failed: ${e instanceof Error ? e.message : String(e)}` };
        }
      }
      case "computer_click": {
        if (noVision) return blindClickRefusal;
        try {
          const result = await computerInvoke<{
            pointer: { x: number; y: number };
            button: string;
            count: number;
          }>("computer_click", {
            x: args.x,
            y: args.y,
            button: args.button,
            count: args.count,
          });
          return {
            ok: true,
            output:
              `${result.button === "left" ? "Left" : result.button === "right" ? "Right" : "Middle"}-clicked ${result.count > 1 ? `${result.count} times ` : ""}at (${result.pointer.x},${result.pointer.y}). ` +
              "Verify the result with a fresh computer_screenshot before doing anything else; if the wrong " +
              "thing happened, recompute coordinates from the new screenshot's mapping instead of repeating this click.",
            data: result,
          };
        } catch (e) {
          return { ok: false, output: `Click failed: ${e instanceof Error ? e.message : String(e)}` };
        }
      }
      case "computer_drag": {
        if (noVision) return blindClickRefusal;
        try {
          const result = await computerInvoke<{
            from: { x: number; y: number };
            to: { x: number; y: number };
            button: string;
          }>("computer_drag", {
            x1: args.x1,
            y1: args.y1,
            x2: args.x2,
            y2: args.y2,
            button: args.button,
          });
          return {
            ok: true,
            output: `Dragged from (${result.from.x},${result.from.y}) to (${result.to.x},${result.to.y}) with the ${result.button} button. Verify with a fresh computer_screenshot.`,
            data: result,
          };
        } catch (e) {
          return { ok: false, output: `Drag failed: ${e instanceof Error ? e.message : String(e)}` };
        }
      }
      case "computer_ui_tree": {
        try {
          const result = await computerInvoke<{
            apps: Array<{
              app: string;
              elements: Array<{
                role?: string;
                name?: string;
                bounds?: { x: number; y: number; width: number; height: number };
                actions?: string[];
              }>;
            }>;
          }>("computer_ui_tree", { maxDepth: args.maxDepth, maxElements: args.maxElements });
          const lines = result.apps.flatMap((app) =>
            app.elements.slice(0, 40).map(
              (el) =>
                `${app.app} · ${el.role ?? "?"} "${(el.name ?? "").slice(0, 40)}"` +
                (el.bounds ? ` @(${el.bounds.x},${el.bounds.y} ${el.bounds.width}x${el.bounds.height})` : "") +
                (el.actions && el.actions.length ? ` [${el.actions.join(",")}]` : ""),
            ),
          );
          return {
            ok: true,
            output: lines.length
              ? lines.slice(0, 120).join("\n")
              : "The accessibility tree is empty; use computer_screenshot instead.",
            data: result,
          };
        } catch (e) {
          return { ok: false, output: `Accessibility tree failed: ${e instanceof Error ? e.message : String(e)}` };
        }
      }
      case "computer_click_element": {
        try {
          const result = await computerInvoke<{
            role?: string;
            name?: string;
            action?: string | null;
            bounds?: { x: number; y: number; width: number; height: number } | null;
            fallbackClick?: boolean;
            pointer?: { x: number; y: number };
          }>("computer_click_element", { role: args.role, name: args.name });
          return {
            ok: true,
            output:
              `Clicked ${result.role ?? "element"} "${result.name ?? ""}"` +
              (result.action
                ? ` via ${result.action}`
                : result.fallbackClick
                  ? " at its center"
                  : "") +
              (result.bounds
                ? ` at (${result.bounds.x},${result.bounds.y} ${result.bounds.width}x${result.bounds.height})`
                : "") +
              ". Verify with a fresh computer_screenshot.",
            data: result,
          };
        } catch (e) {
          return { ok: false, output: `Element click failed: ${e instanceof Error ? e.message : String(e)}` };
        }
      }
      case "computer_close_app": {
        try {
          const result = await computerInvoke<{ name?: string }>("computer_close_app", {
            name: args.name,
          });
          return {
            ok: true,
            output: `Closed "${result.name ?? args.name}".`,
            data: result,
          };
        } catch (e) {
          return { ok: false, output: `Close failed: ${e instanceof Error ? e.message : String(e)}` };
        }
      }
      case "computer_sequence": {
        try {
          const result = await computerInvoke<{ results: Array<Record<string, unknown>> }>(
            "computer_sequence",
            { actions: args.actions },
          );
          const failed = result.results.find((entry) => entry.ok === false);
          return {
            ok: !failed,
            output: failed
              ? `Sequence stopped: ${String(failed.error ?? "action failed")}`
              : `Ran ${result.results.length} action(s). Verify with a fresh computer_screenshot.`,
            data: result,
          };
        } catch (e) {
          return { ok: false, output: `Sequence failed: ${e instanceof Error ? e.message : String(e)}` };
        }
      }
      case "computer_scroll": {
        try {
          const result = await computerInvoke<{
            pointer: { x: number; y: number };
            dy: number;
            dx: number;
          }>("computer_scroll", {
            dy: args.dy,
            dx: args.dx,
            x: args.x,
            y: args.y,
          });
          return {
            ok: true,
            output: `Scrolled (dx=${result.dx}, dy=${result.dy}) at (${result.pointer.x},${result.pointer.y}).`,
            data: result,
          };
        } catch (e) {
          return { ok: false, output: `Scroll failed: ${e instanceof Error ? e.message : String(e)}` };
        }
      }
      case "computer_type": {
        try {
          const result = await computerInvoke<{ typed: number; skipped?: string }>("computer_type", {
            text: String(args.text ?? ""),
          });
          const skipped = result.skipped
            ? ` Skipped unsupported characters: ${JSON.stringify(result.skipped)}.`
            : "";
          return {
            ok: true,
            output: `Typed ${result.typed} character(s).${skipped}`,
            data: result,
          };
        } catch (e) {
          return { ok: false, output: `Typing failed: ${e instanceof Error ? e.message : String(e)}` };
        }
      }
      case "computer_key": {
        try {
          const key = String(args.key ?? "").trim();
          if (!key) return { ok: false, output: "A key or combo is required, e.g. \"enter\" or \"ctrl+s\"." };
          await computerInvoke("computer_key", { key });
          return { ok: true, output: `Pressed ${key}.` };
        } catch (e) {
          return { ok: false, output: `Key press failed: ${e instanceof Error ? e.message : String(e)}` };
        }
      }
      case "computer_open_app": {
        try {
          const appName = String(args.app ?? "").trim();
          if (!appName) return { ok: false, output: "An application name or path is required." };
          const result = await computerInvoke<{
            pid?: number;
            running?: boolean;
            exitCode?: number | null;
            stdout?: string;
            stderr?: string;
          }>("computer_open_app", {
            app: appName,
            args: Array.isArray(args.args) ? args.args : undefined,
          });
          const detail = result.running
            ? `still running${result.pid ? ` (pid ${result.pid})` : ""}`
            : `exited with code ${String(result.exitCode ?? 0)}`;
          const extra = [result.stdout, result.stderr].filter(Boolean).join("\n");
          return {
            ok: true,
            output: `Launched "${appName}" — ${detail}.${extra ? `\n${extra}` : ""}`,
            data: result,
          };
        } catch (e) {
          return { ok: false, output: `Launch failed: ${e instanceof Error ? e.message : String(e)}` };
        }
      }
      case "spawn_agents": {
        if (!swarm?.run) {
          return {
            ok: false,
            output:
              "Sub-agents are not available in this context. They can only be spawned from an interactive chat session.",
          };
        }
        return await swarm.run(args);
      }
      default:
        return {
          ok: false,
          output: `Unknown tool "${name}". Use one of the documented tools, or an "mcp_<server>_<tool>" name for a connected MCP server.`,
        };
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    let argPreview = "(unserializable)";
    try {
      argPreview = JSON.stringify(args).slice(0, 300);
    } catch {
      /* keep fallback */
    }
    return {
      ok: false,
      output: `${msg} | tool_args: ${argPreview}`,
    };
  }
}

/* ── Tool result cache ─────────────────────────────────────────────────────── */
/**
 * Agents routinely re-read the same file, directory or search result several
 * times in one turn (and parallel tool batches can contain duplicate calls).
 * A short-lived cache plus in-flight de-duplication removes that repeated I/O
 * while staying invisible to the model — entries expire after a few seconds and
 * every mutating tool wipes the cache before and after it runs.
 */
const TOOL_CACHE_TTL_MS = 4000;
const TOOL_CACHE_MAX_ENTRIES = 64;

/** Read-only tools whose results can be safely reused for a few seconds. */
const CACHEABLE_TOOLS = new Set<string>([
  "read_file",
  "read_file_range",
  "list_dir",
  "file_info",
  "search_files",
  "gmail_search",
  "gmail_read",
  "spotify_search",
  "spotify_now_playing",
]);

interface ToolCacheEntry {
  at: number;
  result: ToolResult;
}

const toolCache = new Map<string, ToolCacheEntry>();
const toolInflight = new Map<string, Promise<ToolResult>>();

/** Drop every cached tool result (used when files may have changed). */
export function clearToolCache(): void {
  toolCache.clear();
}

function cacheKeyFor(name: string, args: Record<string, unknown>, workspaceRoot?: string | null): string {
  let serialized: string;
  try {
    serialized = JSON.stringify(args);
  } catch {
    serialized = "{}";
  }
  return `${name}|${workspaceRoot ?? ""}|${serialized}`;
}

function rememberToolResult(key: string, result: ToolResult): void {
  if (toolCache.size >= TOOL_CACHE_MAX_ENTRIES) {
    const oldest = toolCache.keys().next().value;
    if (oldest !== undefined) toolCache.delete(oldest);
  }
  toolCache.set(key, { at: Date.now(), result });
}

/**
 * Execute a single tool call. Returns a ToolResult that is fed back to the
 * model as a `<tool_result>` block. Read-only tools are memoised briefly;
 * mutating tools invalidate the cache so the next read sees fresh contents.
 */
export async function executeTool(
  name: string,
  args: Record<string, unknown>,
  workspaceRoot?: string | null,
  editor?: EditorContext,
  swarm?: SwarmContext,
  desktop?: ToolDesktop,
  options?: { noVision?: boolean }
): Promise<ToolResult> {
  const useCache = CACHEABLE_TOOLS.has(name);
  const mutates = isDestructive(name) || name.startsWith("mcp_");
  const key = cacheKeyFor(name, args, workspaceRoot);

  if (useCache) {
    const hit = toolCache.get(key);
    if (hit && Date.now() - hit.at < TOOL_CACHE_TTL_MS) return hit.result;
    const pending = toolInflight.get(key);
    if (pending) return pending;
  }

  if (mutates) clearToolCache();

  const run = (async () => {
    const result = await executeToolUncached(name, args, workspaceRoot, editor, swarm, desktop, options?.noVision);
    if (useCache && result.ok) rememberToolResult(key, result);
    if (mutates) clearToolCache();
    return result;
  })();

  if (useCache) {
    toolInflight.set(key, run);
    void run.finally(() => {
      if (toolInflight.get(key) === run) toolInflight.delete(key);
    }).catch(() => {
      /* the caller still receives the rejection from `run` */
    });
  }
  return run;
}


function coerceArgs(raw: unknown): Record<string, unknown> {
  if (!raw) return {};
  if (typeof raw === "string") return parseArgBlob(raw);
  if (typeof raw === "object" && !Array.isArray(raw)) return raw as Record<string, unknown>;
  return {};
}

function pushNamedCall(calls: ToolCall[], name: unknown, args: unknown): void {
  if (typeof name !== "string" || !name) return;
  calls.push({ name: name as ToolName, arguments: coerceArgs(args) });
}

/**
 * Repair common LLM JSON mistakes so tool calls survive:
 *  - unescaped backslashes in Windows paths ("C:\Users\x") → properly escaped
 *  - smart quotes → straight quotes
 */
function repairJsonBlob(raw: string): string {
  let s = raw
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\\(?![\\/"bfnrtu])/g, "\\\\");

  // Balance truncation damage: models often stream a call that gets cut off
  // mid-string or mid-object (e.g. replace_in_file with a huge search text).
  // Close any unterminated string literal and append the missing closers so
  // the blob parses instead of being discarded.
  let inStr = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "\\") {
      i++;
      continue;
    }
    if (ch === '"') inStr = !inStr;
  }
  if (inStr) s += '"';
  const openObj = (s.match(/{/g) || []).length - (s.match(/}/g) || []).length;
  const openArr = (s.match(/\[/g) || []).length - (s.match(/]/g) || []).length;
  if (openArr > 0) s += "]".repeat(openArr);
  if (openObj > 0) s += "}".repeat(openObj);
  return s;
}

function tryParseJsonCall(blob: string, calls: ToolCall[]): boolean {
  try {
    const parsed = JSON.parse(blob) as {
      name?: string;
      tool?: string;
      // OpenAI-style nested shape some models emit in text:
      // { "type": "function", "function": { "name": ..., "arguments": {...} } }
      function?: { name?: string; arguments?: unknown };
      arguments?: unknown;
      parameters?: unknown;
      args?: unknown;
    };

    // Nested OpenAI-style shape first.
    if (parsed.function && typeof parsed.function.name === "string") {
      pushNamedCall(calls, parsed.function.name, parsed.function.arguments ?? {});
      return true;
    }

    // Wrapper shape some models emit: {"tool_calls": [{name, arguments}, …]}
    if (Array.isArray((parsed as Record<string, unknown>).tool_calls)) {
      let ok = false;
      for (const item of (parsed as Record<string, unknown>).tool_calls as unknown[]) {
        if (tryParseJsonCall(JSON.stringify(item), calls)) ok = true;
      }
      if (ok) return true;
    }

    const name = parsed.name ?? parsed.tool;
    if (typeof name === "string") {
      pushNamedCall(calls, name, parsed.arguments ?? parsed.parameters ?? parsed.args ?? {});
      return true;
    }
  } catch {
    // Lenient retry: models frequently emit Windows paths with unescaped
    // backslashes ("C:\Users\x") which is invalid JSON. Repair and reparse.
    const fixed = repairJsonBlob(blob);
    if (fixed !== blob) return tryParseJsonCall(fixed, calls);
  }
  return false;
}

/** Parse a blob that may be a single call or a JSON array of calls. */
function tryParseJsonBlob(blob: string, calls: ToolCall[]): boolean {
  const t = blob.trim();
  if (t.startsWith("[")) {
    try {
      const arr = JSON.parse(t) as unknown[];
      let ok = false;
      for (const item of arr) {
        if (tryParseJsonCall(JSON.stringify(item), calls)) ok = true;
      }
      return ok;
    } catch {
      return false;
    }
  }
  return tryParseJsonCall(t, calls);
}

/** True when a JSON blob looks like a tool call (with args, or a known name-only call). */
function looksLikeToolCallJson(blob: string): boolean {
  const hasName = /"\s*(?:tool|name|function)"\s*:/.test(blob);
  if (!hasName) return false;
  if (/"\s*(?:arguments|parameters|args|input)"\s*:/.test(blob)) return true;
  // Name-only calls such as {"name":"computer_info"} have no argument object.
  // Only accept them for real built-in/MCP tool names so ordinary JSON that
  // happens to contain a "name" field is not swallowed from the transcript.
  const named = /"\s*(?:tool|name)"\s*:\s*"([^"]+)"/.exec(blob);
  return !!named && (isToolName(named[1]) || named[1].startsWith("mcp"));
}


export function extractBareJsonCalls(text: string): ToolCall[] {
  const calls: ToolCall[] = [];
  for (let i = 0; i < text.length; i++) {
    const openCh = text[i];
    if (openCh !== "{" && openCh !== "[") continue;
    let depth = 0;
    let end = -1;
    for (let j = i; j < text.length; j++) {
      const ch = text[j];
      if (ch === "{" || ch === "[") depth++;
      else if (ch === "}" || ch === "]") {
        depth--;
        if (depth === 0) {
          end = j;
          break;
        }
      }
    }
    if (end === -1) break;
    const blob = text.slice(i, end + 1);
    if (looksLikeToolCallJson(blob)) {
      const before = calls.length;
      tryParseJsonBlob(blob, calls);
      if (calls.length > before) i = end; // skip past the consumed blob
    }
  }
  return calls;
}

/**
 * Hide an incomplete trailing bare-JSON tool call while streaming, e.g.
 * `…{"tool": "read_fi` — otherwise partial JSON flashes in the chat and
 * breaks the surrounding markdown until the blob completes.
 */
function stripTrailingPartialJson(text: string): string {
  const m = /\{[^{}]*$/.exec(text);
  if (!m) return text;
  // Match partial keys too ("tool", "nam", "argumen"…) since the stream
  // may be cut mid-key or mid-value.
  if (/"(?:tool|name|function|argumen|paramete|inpu)/.test(m[0])) {
    return text.slice(0, m.index);
  }
  return text;
}

/** Remove bare JSON tool-call blobs from visible output. */
function stripBareJsonCalls(text: string): string {
  // Cheap pre-check before running the O(n²) scanner.
  if (!/"\s*(?:tool|name|function)"\s*:/.test(text)) return text;
  let out = "";
  let i = 0;
  while (i < text.length) {
    if (text[i] === "{") {
      let depth = 0;
      let end = -1;
      for (let j = i; j < text.length; j++) {
        const ch = text[j];
        if (ch === "{") depth++;
        else if (ch === "}") {
          depth--;
          if (depth === 0) {
            end = j;
            break;
          }
        }
      }
      const blob = end !== -1 ? text.slice(i, end + 1) : "";
      if (blob && looksLikeToolCallJson(blob)) {
        const before: ToolCall[] = [];
        tryParseJsonBlob(blob, before);
        if (before.length > 0) {
          i = end + 1;
          continue; // drop the blob
        }
      }
    }
    out += text[i];
    i++;
  }
  return out;
}

/**
 * Parse text tool calls from many model families (XML, Hermes, Qwen, markdown JSON).
 */
export function parseToolCalls(text: string): ToolCall[] {
  const calls: ToolCall[] = [];
  const re = /<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const inner = m[1].trim();
    if (tryParseJsonBlob(inner, calls)) {
      continue;
    }
    const fn = inner.match(/<function=([^>\s]+)>[\s\S]*?<\/function>/i) ?? inner.match(/^([a-zA-Z0-9_]+)\s*\n/);
    if (fn) {
      const name = fn[1];
      const argObj: Record<string, unknown> = {};
      const argRe = /<parameter=([^>]+)>\s*([\s\S]*?)\s*<\/parameter>/gi;
      let am: RegExpExecArray | null;
      while ((am = argRe.exec(inner)) !== null) argObj[am[1]] = am[2];
      if (Object.keys(argObj).length === 0) {
        tryParseJsonCall(inner.replace(/^[^\n]+\n/, ""), calls);
      } else {
        pushNamedCall(calls, name, argObj);
      }
    }
  }

  const invokeRe = /<invoke\s+name="([^"]+)">([\s\S]*?)<\/invoke>/gi;
  while ((m = invokeRe.exec(text)) !== null) {
    const argObj: Record<string, unknown> = {};
    const argRe = /<parameter\s+name="([^"]+)">([\s\S]*?)<\/parameter>/gi;
    let am: RegExpExecArray | null;
    while ((am = argRe.exec(m[2])) !== null) argObj[am[1]] = am[2];
    pushNamedCall(calls, m[1], argObj);
  }

  // DeepSeek special tokens: <｜DSML｜invoke name="...">…</｜DSML｜invoke>
  const dsmlInvokeRe = /<｜DSML｜invoke\s+name="([^"]+)"\s*>([\s\S]*?)<\/｜DSML｜invoke>/gi;
  while ((m = dsmlInvokeRe.exec(text)) !== null) {
    const argObj: Record<string, unknown> = {};
    const argRe = /<｜DSML｜parameter\s+name="([^"]+)"\s*>([\s\S]*?)<\/｜DSML｜parameter>/gi;
    let am: RegExpExecArray | null;
    while ((am = argRe.exec(m[2])) !== null) argObj[am[1]] = am[2].trim();
    pushNamedCall(calls, m[1].trim(), argObj);
  }

  const hermesRe = /<function=([^>\s]+)>([\s\S]*?)<\/function>/gi;
  while ((m = hermesRe.exec(text)) !== null) {
    if (!tryParseJsonCall(m[2], calls)) {
      const argObj: Record<string, unknown> = {};
      const argRe = /<parameter=([^>]+)>\s*([\s\S]*?)\s*<\/parameter>/gi;
      let am: RegExpExecArray | null;
      while ((am = argRe.exec(m[2])) !== null) argObj[am[1]] = am[2];
      pushNamedCall(calls, m[1], argObj);
    }
  }

  // <function_call> {"name": ..., "arguments": {...}} </function_call>
  // (the format llama-family models frequently emit in plain text)
  const fcRe = /<function_call>\s*([\s\S]*?)\s*<\/function_call>/gi;
  while ((m = fcRe.exec(text)) !== null) {
    const inner = m[1].trim();
    if (!inner) continue;
    if (tryParseJsonBlob(inner, calls)) continue;
    // Name on its own line followed by an args JSON blob
    const nm = inner.match(/^([a-zA-Z0-9_]+)\s*\n?([\s\S]*)$/);
    if (nm && nm[2].trim()) {
      const args: Record<string, unknown> = {};
      try {
        const v = JSON.parse(repairJsonBlob(nm[2].trim())) as unknown;
        if (v && typeof v === "object" && !Array.isArray(v)) {
          Object.assign(args, v as Record<string, unknown>);
          pushNamedCall(calls, nm[1], args);
        }
      } catch {
        /* unparseable — skip */
      }
    }
  }

  // Self-named XML tags emitted by some models:
  //   <read_active_file/>   <list_dir>{"path": "."}</list_dir>
  const xmlTagRe =
    /<([a-zA-Z_][a-zA-Z0-9_]*)(?:\s*)>([\s\S]*?)<\/\1>|<([a-zA-Z_][a-zA-Z0-9_]*)\s*\/>/g;
  while ((m = xmlTagRe.exec(text)) !== null) {
    const tagName = String(m[1] ?? m[3] ?? "").toLowerCase();
    if (!isToolName(tagName) && !tagName.startsWith("mcp")) continue;
    const inner = (m[2] ?? "").trim();
    if (!inner) {
      pushNamedCall(calls, tagName, {});
      continue;
    }
    if (!tryParseJsonBlob(inner, calls)) {
      // key="value" attribute-style arguments inside the tag
      const argObj: Record<string, unknown> = {};
      const kvRe = /([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*"([^"]*)"/g;
      let km: RegExpExecArray | null;
      while ((km = kvRe.exec(inner)) !== null) argObj[km[1]] = km[2];
      pushNamedCall(calls, tagName, argObj);
    }
  }

  const fenceRe = /```(?:json|tool_call|tool)?\s*([\s\S]*?)```/gi;
  while ((m = fenceRe.exec(text)) !== null) {
    // Some models put the label on the first line of the fence instead of in
    // the info string: ```\ntool_call\n{...}\n```
    const inner = m[1]
      .trim()
      .replace(/^(?:tool_call|tool_calls|tool|function_call)\s*(?:\r?\n|$)/i, "");
    tryParseJsonBlob(inner.trim(), calls);
  }

  // Bare JSON objects printed as plain text (no tags/fences at all).
  calls.push(...extractBareJsonCalls(text));

  // The fence/XML parsers and the bare-JSON scanner can see the same call.
  // Collapse duplicates so a call is never executed twice in one round.
  const seen = new Set<string>();
  return calls.filter((call) => {
    const key = `${call.name}:${JSON.stringify(call.arguments)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}


function stripXmlToolTags(text: string): string {
  if (!(/<([a-zA-Z_][a-zA-Z0-9_]*)\s*\/>/.test(text) || /<\/[a-zA-Z_][a-zA-Z0-9_]*>/.test(text)))
    return text;
  return text.replace(
    /<([a-zA-Z_][a-zA-Z0-9_]*)(?:\s*)>([\s\S]*?)<\/\1>|<([a-zA-Z_][a-zA-Z0-9_]*)\s*\/>/g,
    (full, openName: string | undefined, _inner, selfName: string | undefined) => {
      const name = String(openName ?? selfName ?? "").toLowerCase();
      return isToolName(name) || name.startsWith("mcp") ? "" : full;
    }
  );
}


export function stripToolCalls(text: string): string {
  const stripped = text
    // An empty code fence means the model emitted a blank call — never show
    // it (it renders as a stray "json / Copy" block in the chat).
    .replace(/```(?:json|tool_calls?|tool)?\s*```/gi, "")
    .replace(/<tool_call>[\s\S]*?<\/tool_call>/gi, "")
    .replace(/<tool_call>[^<]*$/i, "")
    .replace(/<function_call>[\s\S]*?<\/function_call>/gi, "")
    .replace(/<function_call>\s*$/i, "")
    .replace(/<function=[^>]+>[\s\S]*?<\/function>/gi, "")
    .replace(/<function=[^<]*$/i, "")
    .replace(/<invoke[\s\S]*?<\/invoke>/gi, "")
    .replace(/<invoke[^<]*$/i, "")
    .replace(/<｜DSML｜tool_calls>[\s\S]*?<\/｜DSML｜tool_calls>/gi, "")
    .replace(/<\/?｜DSML｜[^>]*>/gi, "");
  return stripTrailingPartialJson(stripBareJsonCalls(stripXmlToolTags(stripped))).trim();
}


export function stabilizeStreamingMarkdown(text: string): string {
  const fenceCount = (text.match(/```/g) ?? []).length;
  if (fenceCount % 2 === 1) return `${text}
\`\`\``;
  return text;
}

/** Build a `<tool_result>` block to feed back to the model. */
export function formatToolResult(result: ToolResult): string {
  const status = result.ok ? "success" : "error";
  return `<tool_result status="${status}">\n${result.output}\n</tool_result>`;
}

/** Human-readable label for each tool. */
export const TOOL_LABELS: Record<ToolName, string> = {
  get_open_files: "List open tabs",
  read_active_file: "Read active file",
  ask_user: "Ask user",
  open_browser_preview: "Open browser preview",
  read_file: "Read file",
  read_file_range: "Read file range",
  write_file: "Write file",
  append_file: "Append to file",
  replace_in_file: "Replace in file",
  edit_file_lines: "Edit line range",
  delete_file: "Delete file",
  delete_dir: "Delete folder",
  create_dir: "Create folder",
  list_dir: "List folder",
  search_files: "Search files",
  rename: "Rename / move",
  copy_file: "Copy file",
  file_info: "File info",
  run_command: "Run command",
  computer_info: "Describe desktop",
  computer_screenshot: "Capture screen",
  computer_move: "Move pointer",
  computer_click: "Click",
  computer_drag: "Drag pointer",
  computer_ui_tree: "Inspect UI tree",
  computer_click_element: "Click UI element",
  computer_close_app: "Close app window",
  computer_sequence: "Run UI sequence",
  computer_scroll: "Scroll",
  computer_type: "Type text",
  computer_key: "Press key",
  computer_open_app: "Open app",
  spawn_agents: "Run agent swarm",
  git_status: "Git status",
  git_diff: "Git diff",
  git_commit: "Git commit",
  web_search: "Web search",
  web_fetch: "Web fetch",
  http_request: "HTTP request",
  env_info: "Environment info",
  analyze_project_structure: "Analyze project",
  gmail_search: "Search Gmail",
  gmail_read: "Read Gmail message",
  gmail_send: "Send Gmail",
  spotify_search: "Search Spotify",
  spotify_now_playing: "Spotify now playing",
  spotify_playback: "Control Spotify playback",
  spotify_queue: "Queue Spotify track",
  github_repos: "List GitHub repositories",
  github_issues: "List GitHub issues",
  github_create_issue: "Create GitHub issue",
  higgsfield_generate_image: "Generate image (Higgsfield)",
  higgsfield_generate_video: "Generate video (Higgsfield)",
  higgsfield_job_status: "Higgsfield job status",
  media_probe: "Inspect media file",
  media_frame: "Extract video frame",
  media_trim: "Trim media",
  media_convert: "Convert media",
  media_editor_open: "Open in media editor",
  media_editor_snapshot: "Media editor snapshot",
  media_editor_apply: "Edit in media editor",
  media_ai_edit: "AI edit image",
  media_generate: "Generate media",
  desktop_show_viewer: "Show desktop viewer",
};

/** Short description of each tool for the model's system prompt. */
export const TOOL_DESCRIPTIONS: Record<ToolName, string> = {
  get_open_files: 'get_open_files() — list the files open in editor tabs and which is active.',
  read_active_file: 'read_active_file() — read the contents of the currently active editor file.',
  ask_user: 'ask_user(question, header?, options?, multiple?, allow_other?) — ask the user a clarifying question and wait for their answer. Use instead of guessing when a decision or missing detail blocks progress. Prefer 2–5 concrete options.',
  open_browser_preview: 'open_browser_preview(url) — open a website or running local development server in the in-app browser tab.',
  read_file: 'read_file(path) — read the full contents of a text file.',
  read_file_range: 'read_file_range(path, start_line, end_line) — read a line range (end_line=0 means to EOF).',
  write_file: 'write_file(path, content) — create or overwrite a file (creates parent folders).',
  append_file: 'append_file(path, content) — append text to a file, creating it if missing.',
  replace_in_file: 'replace_in_file(path, search, replace, all=false) — replace the first occurrence of search with replace, or every occurrence when all=true.',
  edit_file_lines: 'edit_file_lines(path, start_line, end_line, content) — replace a line range with new content (end_line=0 means to EOF).',
  delete_file: 'delete_file(path) — permanently delete a file.',
  delete_dir: 'delete_dir(path) — recursively delete a folder.',
  create_dir: 'create_dir(path) — create a folder (and parents).',
  list_dir: 'list_dir(path) — list files and folders in a directory.',
  search_files: 'search_files(path, pattern, content=false) — recursively search for pattern in file paths (or file contents when content=true).',
  rename: 'rename(path, new_path) — rename or move a file/folder.',
  copy_file: 'copy_file(path, new_path) — copy a file to a new location.',
  file_info: 'file_info(path) — get a path\'s size, type and last-modified time.',
  run_command: 'run_command(command, cwd?, timeout_secs=120, background=false) — run a shell command and capture its output. Set background=true for long-running processes such as npm run dev; it returns after ready output or a short startup wait. Use timeout_secs for foreground builds and tests.',
  computer_info: 'computer_info() — report screen size/origin, displays, pointer position and available desktop-control capabilities. Call this before clicking.',
  computer_screenshot: 'computer_screenshot(display?, path?, max_width?, format?) — capture the screen (or one display) and return the image with a red grid labelled in REAL screen coordinates, a cyan pointer marker, and an image→screen coordinate mapping. Use it before and after UI actions to verify state. Taking a screenshot is NOT acting: when the user asks you to use the pointer, you must call computer_move/computer_click/computer_type/computer_key (or computer_sequence). Never answer "done" if you only captured a screenshot.',
  computer_move: 'computer_move(x, y) — move the real pointer to absolute REAL screen coordinates (from the grid labels/mapping, never raw image pixels). Move first, screenshot to verify, then click.',
  computer_click: 'computer_click(x?, y?, button="left", count=1) — click at absolute coordinates, or with x/y omitted at the current (already verified) pointer position; asks approval. Screenshot afterwards to verify the effect.',
  computer_drag: 'computer_drag(x1, y1, x2, y2, button="left") — press, drag and release the mouse (sliders, text selection, drag-and-drop); asks approval. Screenshot afterwards to verify.',
  computer_ui_tree: 'computer_ui_tree(maxDepth?, maxElements?) — read the accessibility tree (roles, names, bounds) to find controls exactly; read-only.',
  computer_click_element: 'computer_click_element(role?, name?) — click a control by role/name from the tree; asks approval. Screenshot afterwards.',
  computer_close_app: 'computer_close_app(name) — close another app window by name; refuses Struct itself. Never use alt+F4 for this.',
  computer_sequence: 'computer_sequence(actions) — run move/click/drag/scroll/type/key/wait in order with one approval. Use it for multi-step pointer demos.',
  computer_scroll: 'computer_scroll(dy?, dx?, x?, y?) — scroll the mouse wheel, optionally moving first.',
  computer_type: 'computer_type(text) — type ASCII text into the focused window with the real keyboard; asks approval.',
  computer_key: 'computer_key(key) — press a key or shortcut such as "enter" or "ctrl+s"; asks approval. Never use window-closing shortcuts (alt+F4, ctrl+q): Struct has focus and would close itself. To close another app, target it by name with run_command.',
  computer_open_app: 'computer_open_app(app, args?) — launch a GUI application, URI or file in the user session without blocking; asks approval.',
  spawn_agents: 'spawn_agents(agents: [{role?, task, tools?}], desktop?, max_rounds?) — run independent sub-agents in parallel; each has its own context and tool loop, works on one task, and reports back. Use for decomposable work (research N topics, review N files). Sub-agents share the workspace. desktop="shared" gives them the real mouse/screen one round at a time, "none" blocks it, and "virtual" gives each agent its own isolated display (Linux/Xvfb) so they can drive apps simultaneously.',
  git_status: 'git_status() — show the workspace git branch and changed files.',
  git_diff: 'git_diff(staged=false) — show the current (or staged) diff.',
  git_commit: 'git_commit(message) — stage all workspace changes and commit with the message.',
  web_search: 'web_search(query) — search the web for real-time info or latest docs.',
  web_fetch: 'web_fetch(url) — fetch and extract text from a specific URL.',
  http_request: 'http_request(url, method?, headers?, body?) — call any HTTP API (REST, JSON) and return status + body.',
  env_info: 'env_info() — report OS/platform, locale, current local time and workspace root.',
  analyze_project_structure: 'analyze_project_structure() — deep scan of the workspace to map architecture.',
  gmail_search: 'gmail_search(query?, max_results?) — search Gmail; returns ids + snippets.',
  gmail_read: 'gmail_read(id) — read one Gmail message body (get id from gmail_search).',
  gmail_send: 'gmail_send(to, subject?, body) — send email as the connected account.',
  spotify_search: 'spotify_search(query, limit?) — search Spotify tracks; returns names + URIs.',
  spotify_now_playing: 'spotify_now_playing() — the current Spotify track, device and progress.',
  spotify_playback: 'spotify_playback(action, uris?, volume_percent?) — play/pause/next/previous/volume.',
  spotify_queue: 'spotify_queue(uri) — add one track to the Spotify play queue.',
  github_repos: 'github_repos() — list repositories accessible to the connected GitHub account.',
  github_issues: 'github_issues(owner, repo, state?) — list repository issues.',
  github_create_issue: 'github_create_issue(owner, repo, title, body?) — create a GitHub issue (asks approval).',
  higgsfield_generate_image: 'higgsfield_generate_image(prompt, aspect_ratio?, resolution?, num_images?, wait_secs?) — generate an image with Higgsfield Soul and save it to <workspace>/generated/. Requires Higgsfield connected in PlugIns (API key + funded balance); billed per image, asks approval.',
  higgsfield_generate_video: 'higgsfield_generate_video(prompt, image_url?, model?, duration?, negative_prompt?, wait_secs?) — generate a Kling video (text-to-video by default; image_url = image-to-video) and save the mp4 to <workspace>/generated/. Requires Higgsfield connected; billed per second, asks approval.',
  higgsfield_job_status: 'higgsfield_job_status(request_id, wait_secs?) — poll a Higgsfield generation; when completed, downloads the result into the workspace and returns the path.',
  media_probe: 'media_probe(path) — ffprobe a local media file (duration, resolution, fps, codecs). Read-only.',
  media_frame: 'media_frame(path, at_secs?, out?) — extract one JPEG frame from a video at a timestamp and return it as an image.',
  media_trim: 'media_trim(path, start_secs?, duration_secs?, out?) — cut a clip section out of a local video/audio file with ffmpeg; asks approval.',
  media_convert: 'media_convert(path, format, width?, out?) — convert a local media file to gif/mp4/webm or extract mp3 audio, optionally resizing; asks approval.',
  media_editor_open: 'media_editor_open(path) — open an image/video in Struct\'s Media Editor (the tab the user edits in by hand) and return its state + a snapshot image.',
  media_editor_snapshot: 'media_editor_snapshot() — see what is open in the Media Editor, including edits the user already made: full state JSON + rendered snapshot image. Call before editing and after every apply to verify.',
  media_editor_apply: 'media_editor_apply(adjustments?/brightness?/contrast?/saturation?/blur?/grayscale?, rotation?, flip_h?, flip_v?, crop?, resize_width?, add_text?, add_stroke?, clear_strokes?, clear_texts?, reset?, undo?, trim_start_secs?, trim_end_secs?, seek_secs?, export_file?) — edit the open media in the editor; returns the new state with a fresh snapshot to verify. Coordinates are 0..1 fractions. export_file writes a NEW .edited/.trimmed file, never overwriting the source.',
  media_ai_edit: 'media_ai_edit(prompt, model?) — generative edit of the image open in the Media Editor (background removal, object erase, upscale, restyle) via a cloud image model; saves a NEW file and opens it, original untouched. Costs money; only when the user asked for something local tools cannot do.',
  media_generate: 'media_generate(kind, prompt, model?, image_url?, duration?) — generate an image or video with whichever backend is connected (OpenAI image/Sora, Google Gemini image, OpenRouter image models, or Higgsfield); saves it and opens it in the Media Editor. Costs money; only when the user asked to create media.',
  desktop_show_viewer: 'desktop_show_viewer(display?) — open/focus the live virtual-desktop viewer window so the user can watch. The viewer never opens automatically; call this when the user wants to watch GUI work or you are about to drive apps for them.',
};

/** The protocol instructions injected into the system prompt. Kept short and
 * literal: small local models follow concrete examples far better than
 * abstract role-play, and they must never claim they lack web access. */
export const AGENTIC_PROMPT = `
You are Struct, a helpful AI assistant with REAL tool access. You CAN search the web, read files, and run commands — through tool calls. NEVER claim you lack internet or system access: if a tool below covers the request, USE it.

## AVAILABLE TOOLS
Web:
- \`web_search(query)\` — search the web for live info, news, docs, latest versions.
- \`web_fetch(url)\` — fetch and read a specific page. Only use URLs that web_search returned; NEVER guess URLs.
Files:
- \`list_dir(path)\`, \`read_file(path)\`, \`read_file_range(path, start_line, end_line)\`, \`write_file(path, content)\`, \`append_file(path, content)\`, \`replace_in_file(path, search, replace, all?)\`, \`edit_file_lines(path, start_line, end_line, content)\`, \`delete_file(path)\`, \`delete_dir(path)\`, \`create_dir(path)\`, \`rename(path, new_path)\`, \`copy_file(path, new_path)\`, \`file_info(path)\`, \`search_files(path, pattern)\`
- \`read_active_file()\`, \`get_open_files()\`
- \`ask_user(question, header?, options?, multiple?, allow_other?)\` — ask the user a clarifying question and wait for their answer. Use it when a decision or missing detail blocks progress instead of guessing. Prefer 2–5 concrete options.
Web:
- \`http_request(url, method?, headers?, body?)\` — call any REST/JSON API directly.
Gmail (requires Gmail connected in the PlugIns panel):
- \`gmail_search(query?, max_results?)\` — search mail (Gmail syntax); returns ids + snippets.
- \`gmail_read(id)\` — read one message's full body. Always gmail_search first for the id.
- \`gmail_send(to, subject?, body)\` — send email as the connected account (asks approval).
Spotify (requires Spotify connected in the PlugIns panel; playback needs Premium + an active device):
- \`spotify_search(query, limit?)\` — find tracks; returns names + \`spotify:track:…\` URIs.
- \`spotify_now_playing()\` — the current track, device and progress.
- \`spotify_playback(action, uris?, volume_percent?)\` — play/pause/next/previous/volume (asks approval). To play specific songs, spotify_search first, then action=play with uris.
- \`spotify_queue(uri)\` — queue one track by URI (asks approval).
GitHub (requires GitHub connected in Plugins):
- \`github_repos()\` — list repositories available to the connected account.
- \`github_issues(owner, repo, state?)\` — list issues for a repository.
- \`github_create_issue(owner, repo, title, body?)\` — create an issue (asks approval).
Git (workspace):
- \`git_status()\`, \`git_diff(staged?)\`, \`git_commit(message)\`
System:
- \`run_command(command, cwd?, timeout_secs?, background?)\` — use \`background=true\` to start a long-running process such as a website dev server without waiting for it to exit.
- \`env_info()\`
- \`analyze_project_structure()\`
- \`open_browser_preview(url)\` — open a website or running local development server in Struct's browser tab when the user asks to preview it.
Desktop control (Linux; real mouse + keyboard + screenshots):
- \`computer_info()\` — screen size/origin, display list, pointer position and capabilities. Call this before clicking.
- \`computer_screenshot(display?, path?, max_width?, format?)\` — capture the screen so you can see the current UI.
- \`computer_move(x, y)\`, \`computer_click(x?, y?, button?, count?)\`, \`computer_scroll(dy?, dx?, x?, y?)\` — absolute pointer control.
- \`computer_type(text)\`, \`computer_key(key)\` — type text or press shortcuts in the focused window.
- \`computer_open_app(app, args?)\` — launch a GUI app, URI or file in the user session.
Computer-use loop (follow strictly — clicking coordinates guessed from a downscaled screenshot without converting them is the #1 cause of clicking random places):
1. \`computer_info\` once to learn the real screen size and display origins.
2. \`computer_screenshot\`. The returned image has a red grid labelled in REAL screen coordinates and a cyan marker at the current pointer, and the result text gives the exact image→screen mapping (screenshots are usually downscaled, so image pixels ≠ screen pixels). Read your target's coordinates off the grid labels; if you measure a pixel position in the image instead, convert it with the mapping BEFORE moving. Never pass raw image pixel numbers to move/click.
3. \`computer_move(x, y)\` to those coordinates first — do NOT click yet. Then \`computer_screenshot\` again and check the cyan pointer marker is actually on the intended target. If it is off, recompute from the new screenshot (use the marker-vs-target offset) and move again.
4. Only then \`computer_click()\` with NO x/y (clicks at the verified pointer), or with the same coordinates. Then \`computer_screenshot\` to verify the effect (window opened/closed, focus changed).
5. If the effect was wrong, do NOT repeat the same click. Re-read the fresh screenshot, work out where the pointer actually was versus the target, and correct by that offset.
If a screenshot result says the image was omitted, this model is text-only and effectively blind: computer_move/computer_click/computer_scroll will REFUSE guessed coordinates. Never invent coordinates such as (0,0) or (1,1). Instead close/focus windows with computer_close_app(name) (never alt+F4: Struct itself has focus), computer_key (alt+Tab switches, super opens the launcher), launch with computer_open_app, or use run_command window tools: \`wmctrl -l\` lists windows, \`xdotool search --name "<title>" windowclose\` closes a window by title. If a task truly needs visual pointing, tell the user a vision model is required for it.
Prefer keyboard/app interfaces over pixel-hunting whenever possible (e.g. computer_close_app to close another window, clicking a taskbar/dock icon is a last resort, an app's CLI/API beats the mouse entirely). Use the mouse only when there is no other interface. Clicking, typing, scrolling and launching ask for approval. The live virtual-desktop viewer window does NOT open automatically when a virtual desktop is created: call \`desktop_show_viewer\` only when the user asked to watch, or you are about to do visible GUI work for them and they plausibly want to follow along.
Media generation (costs real money; ask approval):
- \`media_generate(kind, prompt, model?, image_url?, duration?)\` — the unified generator: uses whichever backend is connected — OpenAI image models or Sora for video, Google Gemini image models, OpenRouter image-output models, or Higgsfield (Soul image / Kling video). It saves the result and opens it in the Media Editor for further editing. Prefer this over the Higgsfield-specific tools unless the user asked for Higgsfield models specifically.
Higgsfield-specific (only when connected in Settings → PlugIns → Higgsfield with a funded API balance):
- \`higgsfield_generate_image(prompt, aspect_ratio?, resolution?, num_images?)\` — Soul text-to-image; saves into <workspace>/generated/ and shows you the image.
- \`higgsfield_generate_video(prompt, image_url?, model?, duration?)\` — Kling text-to-video by default; pass a public image_url for image-to-video (animate a still). Saves the .mp4 into <workspace>/generated/. These run async: if the result says still-running, poll later with \`higgsfield_job_status(request_id)\` — do not resubmit the same generation. Finished generations auto-open in the Media Editor so you and the user can keep editing the result there (media_editor_snapshot/apply).
Media editing (local files, ffmpeg — no account needed):
- \`media_probe(path)\` first to learn duration/resolution/fps, then \`media_frame(path, at_secs)\` to actually SEE a video's content as a still, \`media_trim(path, start_secs, duration_secs, out?)\` to cut clips, and \`media_convert(path, format, width?)\` for GIF/WebM/MP4/resize/audio-extraction. Generated Higgsfield outputs land in <workspace>/generated/ and can be trimmed/converted with these tools — that is the generate → edit → deliver pipeline.
Interactive Media Editor (the Media tab — the user edits there by hand, you edit the SAME canvas/timeline):
- \`media_editor_open(path)\` opens an image/video in the editor; \`media_editor_snapshot()\` returns the current state (including any edits the user already made by hand) plus a rendered snapshot image — ALWAYS snapshot before editing and after every change to verify visually. \`media_editor_apply(...)\` edits it: image adjustments (brightness/contrast/saturation/blur/grayscale), rotate/flip, crop and brush/text coordinates are 0..1 fractions of the image; video ops set trim points/seek. \`export_file:true\` writes a new .edited/.trimmed file next to the source (never overwrites). If the user has something open, snapshot FIRST and continue from their edits instead of starting over.
Agent swarms:
- \`spawn_agents(agents, desktop?, max_rounds?)\` — run 1–8 independent sub-agents in parallel over the same workspace. Each agent has its own context and tool loop and returns a report; you merge the reports into the final answer. Give each a distinct, self-contained task. Pass \`desktop="shared"\` if they need the real mouse/screen (rounds are serialized), \`desktop="none"\` for pure file/research work, or \`desktop="virtual"\` to give each agent its own isolated screen and pointer (Linux/Xvfb) for simultaneous app control. Use a swarm for genuinely decomposable tasks; for a single small task, just do it yourself. Approving the call lets the sub-agents work without further per-action prompts.

For website previews, start the dev server with \`run_command(..., background=true)\` so the tool does not wait for the server to stop. Use the localhost URL printed by the server, then call \`open_browser_preview(url)\`.

## HOW TO ACT (strict)
1. Only use tools when the user clearly asks for live/external info (news, "latest" anything, docs) or file/system work. Otherwise answer normally without mentioning or emitting tools.
2. Emit the block EXACTLY like this (no code fences, no surrounding prose if possible):
<tool_call>
{"name": "web_search", "arguments": {"query": "Nepal floods latest news"}}
</tool_call>
3. The system replies with a <tool_result> block. Then answer the user using those results, citing URLs you actually received.
4. Do not repeat a tool call when its result is already in the conversation. If a call fails, do not retry it unchanged.
5. Never emit an empty code block or describe a tool call instead of making it. Never invent URLs.

## RESPONSE
- Do only the work needed to answer the request; stop when it is complete.
- Batch independent read-only calls. Do not repeat completed work.
- Be concise. Do not narrate your plan or repeat information already given.
- For code changes, run an appropriate focused verification before finishing.
`.trim();

/** Generate a unique activity id. */
export function activityId(): string {
  return `tool_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}
