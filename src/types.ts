/*
 * Author: madhusudhan
 * Check the LICENSE in the GitHub repo (https://github.com/f-ai-labs/Struct) for more information on permissions to use this code.
 */
export type ProviderId =
  | "openai"
  | "openrouter"
  | "freellmapi"
  | "groq"
  | "nvidia"
  | "deepseek"
  | "mistral"
  | "together"
  | "fireworks"
  | "cerebras"
  | "perplexity"
  | "xai"
  | "deepinfra"
  | "sambanova"
  | "anthropic"
  | "google"
  | "ollama"
  | "llamacpp"
  | "vercel"
  | "huggingface"
  | "custom";

export type ToolAllowance = "all" | "read-only" | "none";

/** Tool groups the agent permission matrix switches independently. */
export type ToolCategoryId =
  | "files-read"
  | "files-write"
  | "shell"
  | "network"
  | "desktop"
  | "swarm"
  | "media"
  | "integrations"
  | "mcp";

/** Per-category grants applied while the tool allowance is "all". */
export type ToolPermissions = Record<ToolCategoryId, boolean>;

export const DEFAULT_TOOL_PERMISSIONS: ToolPermissions = {
  "files-read": true,
  "files-write": true,
  shell: true,
  network: true,
  desktop: true,
  swarm: true,
  media: true,
  integrations: true,
  mcp: true,
};

export const TOOL_CATEGORY_IDS: ToolCategoryId[] = [
  "files-read",
  "files-write",
  "shell",
  "network",
  "desktop",
  "swarm",
  "media",
  "integrations",
  "mcp",
];

export interface NativeToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
  /** Gemini thinking models: opaque signature returned with a functionCall
   * part — it must be replayed verbatim in later turns or the API 400s
   * ("Function call is missing a thought_signature"). */
  thoughtSignature?: string;
}

/** A file or folder the user attached to a prompt. Displayed as a chip in the
 *  chat bubble and read into hidden context for the model. */
export interface MessageAttachment {
  /** Absolute path, used to read the contents. */
  path: string;
  /** Display name (basename). */
  name: string;
  kind: "file" | "folder";
}

export interface Message {
  role: "user" | "assistant" | "system" | "tool";
  content: string;
  /** Request id used to correlate prompts sent from the CODE-OSS chat bridge. */
  bridgeRequestId?: string;
  /** Assistant-native tool invocations (OpenAI/Anthropic/Ollama/Gemini). */
  toolCalls?: NativeToolCall[];
  /** Tool-result correlation id when role is `tool`. */
  toolCallId?: string;
  toolName?: string;
  /** Data-URL images (usually screenshots) attached to this message. They are
   *  transient: persisted chats drop them so a long computer-use session does
   *  not balloon the session store. */
  images?: string[];
  /** Provider that generated this assistant message, captured when the request
   *  started. Keeps each reply's agent logo stable even after the user switches
   *  agents mid-chat. */
  provider?: ProviderId;
  /** Model id that generated this assistant message. */
  model?: string;
  /** Hidden context for user messages (inlined attachment contents, folder
   *  listings, …). Sent to the provider together with `content`, but never
   *  rendered in the chat bubble — a large file must not turn the message into
   *  a wall of text. */
  context?: string;
  /** The agent's narration from tool rounds that were followed by more work.
   *  Shown in a collapsible panel, kept out of the final answer, and never
   *  sent back to the provider. */
  reasoning?: string;
  /** Files/folders attached to a user message, shown as chips. */
  attachments?: MessageAttachment[];
}

export interface ChatSession {
  id: string;
  title: string;
  messages: Message[];
  /** Workspace/project this conversation belongs to, when it was started with
   *  a folder open. */
  workspaceRoot?: string;
  /** Tool activity grouped by assistant response so it survives chat switches. */
  activities?: import("./agentic").AgenticActivity[];
  createdAt: number;
  updatedAt: number;
  /** Per-session AI settings (model/provider) so each chat tab can use a different AI. */
  settings?: AISettings;
  /** Messages are in memory (false = metadata only, reloaded from disk on open). */
  messagesLoaded?: boolean;
  /** Message count kept while the messages are unloaded. */
  messageCount?: number;
}

export interface AISettings {
  /** Which AI provider to talk to. Drives auth, endpoint and response parsing. */
  provider: ProviderId;
  apiKey: string;
  model: string;
  baseUrl: string;
  systemPrompt: string;
  temperature: number;
  /** When true, agent file edits & commands run without an approval dialog. */
  autoApproveTools?: boolean;
  /** Limits which tools the agent can use. */
  toolAllowance?: ToolAllowance;
  /** Per-category grants for the "all" allowance (missing = allowed). */
  toolPermissions?: ToolPermissions;
  /** Context window requested from local runtimes (Ollama `num_ctx`,
   *  llama.cpp `--ctx-size`). 0 = leave the runtime default. */
  localContextTokens?: number;
  /** ISO write-time stamped by saveSettings() — lets the local-vs-cloud merge
   *  in bootstrapCloud pick the newer side (same policy as chats). Absent on
   *  rows written before this field existed; the merge treats those as local. */
  updatedAt?: string;
}

/** Defaults for every field. Adding a new field here keeps old saved
 *  settings (loaded via `{ ...DEFAULT_SETTINGS, ...parsed }`) valid. */
export const DEFAULT_SETTINGS: AISettings = {
  provider: "openai",
  apiKey: "",
  model: "gpt-4o-mini",
  baseUrl: "https://api.openai.com/v1",
  systemPrompt: "You are a helpful, professional assistant.",
  temperature: 0.7,
  autoApproveTools: false,
  toolAllowance: "all",
  toolPermissions: DEFAULT_TOOL_PERMISSIONS,
  localContextTokens: 16384,
};

const STORAGE_KEY = "neochat.settings.v1";

export function loadSettings(): AISettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw);
    // The provider key is never read back from disk — BYOK keys are account
    // only (src/lib/byok.ts) and get injected at runtime (src/store.ts already
    // strips them on write).
    return { ...DEFAULT_SETTINGS, ...parsed, apiKey: "" };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: AISettings): void {
  // Never persist the provider key: it is the paid, account-only BYOK secret
  // and would otherwise survive sign-out in localStorage.
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...settings, apiKey: "" }));
}
