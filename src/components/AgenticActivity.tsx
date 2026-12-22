/*
 * Author: madhusudhan
 * Check the LICENSE in the GitHub repo (https://github.com/Lumorix-studios/Struct) for more information on permissions to use this code.
 */
import { useEffect, useMemo, useState } from "react";
import hljs from "highlight.js/lib/common";
import type { AgenticActivity as AgenticActivityType, FsEntry, WebSearchResult } from "../agentic";
import { TOOL_LABELS } from "../agentic";
import { IoChevronForward, IoFolder } from "react-icons/io5";
import { HugeiconsIcon } from "@hugeicons/react";
import type { IconSvgElement } from "@hugeicons/react";
import {
  CommandLineIcon,
  BrowserIcon,
  CodeIcon,
  Delete02Icon,
  Edit02Icon,
  File01Icon,
  Folder01Icon,
  GlobeIcon,
  Search01Icon,
} from "@hugeicons/core-free-icons";
import { useTranslation } from "../i18n";
import CallChip from "../../components/CallChip";
import AgentGate from "./AgentGate";

interface AgenticActivityProps {
  items: AgenticActivityType[];
  pending: AgenticActivityType | null;
  onApprove: (id: string, scope?: "once" | "session") => void;
  onDeny: (id: string) => void;
}

function toolName(tool: string): string {
  return TOOL_LABELS[tool as keyof typeof TOOL_LABELS] ?? tool;
}

function duration(ms: number | undefined): string {
  if (ms == null) return "";
  return `${(ms / 1000).toFixed(1)}s`;
}

function toolIcon(tool: string): IconSvgElement {
  if (/^computer_/.test(tool)) return CommandLineIcon;
  if (/web_search|web_fetch|http_request|gmail|spotify/i.test(tool)) return GlobeIcon;
  if (/run_command|terminal|shell|process/i.test(tool)) return CommandLineIcon;
  if (/git_commit|git_status|git_diff/i.test(tool)) return CodeIcon;
  if (/search_files|list_dir|analyze_project_structure|get_open_files/i.test(tool)) return Folder01Icon;
  if (/delete/i.test(tool)) return Delete02Icon;
  if (/write|append|replace|edit|rename|copy|create/i.test(tool)) return Edit02Icon;
  if (/read_file|file_info|read_active_file/i.test(tool)) return File01Icon;
  if (/browser|url|web/i.test(tool)) return BrowserIcon;
  return Search01Icon;
}

/** Renders the icon for a tool, picking the right component for the icon set. */
function ToolIcon({ tool }: { tool: string }) {
  return <HugeiconsIcon icon={toolIcon(tool)} size={16} strokeWidth={1.7} className="shrink-0" />;
}

const FILE_TOOLS = /read_file|read_active_file|write_file|append_file|replace_in_file|edit_file_lines|delete_file|file_info|rename|copy_file/;
const FOLDER_TOOLS = /list_dir|delete_dir|create_dir/;

function baseName(p: string): string {
  return p.split(/[\\/]/).filter(Boolean).pop() || p;
}

const EXT_TO_HLJS: Record<string, string> = {
  ts: "typescript", tsx: "typescript", js: "javascript", jsx: "javascript", mjs: "javascript", cjs: "javascript",
  py: "python", rb: "ruby", rs: "rust", go: "go", java: "java", c: "c", h: "c", cpp: "cpp", cxx: "cpp", cc: "cpp", hpp: "cpp",
  cs: "csharp", php: "php", sh: "bash", bash: "bash", zsh: "bash", json: "json", yaml: "yaml", yml: "yaml", toml: "ini",
  md: "markdown", css: "css", scss: "scss", html: "xml", htm: "xml", xml: "xml", sql: "sql", swift: "swift",
  kt: "kotlin", kts: "kotlin", scala: "scala", lua: "lua", pl: "perl", r: "r",
};

/** highlight.js language for a file path's extension, when one is registered. */
function languageForPath(path: unknown): string | undefined {
  if (typeof path !== "string") return undefined;
  const ext = path.split(".").pop()?.toLowerCase();
  const lang = ext ? EXT_TO_HLJS[ext] : undefined;
  return lang && hljs.getLanguage(lang) ? lang : undefined;
}

/**
 * Split highlight.js HTML into per-line fragments. Spans are closed at each
 * newline and reopened on the next line, so multi-line strings/comments keep
 * their color without invalid nesting in any single row.
 */
function highlightedLines(html: string): string[] {
  const tokens = html.match(/<[^>]+>|[^<]+/g) ?? [];
  const lines: string[][] = [];
  const stack: string[] = [];
  let current: string[] = [];
  for (const tok of tokens) {
    if (tok.startsWith("</")) {
      stack.pop();
      current.push(tok);
    } else if (tok.startsWith("<")) {
      stack.push(tok);
      current.push(tok);
    } else {
      const parts = tok.split("\n");
      parts.forEach((part, i) => {
        if (i > 0) {
          current.push(stack.map(() => "</span>").join(""));
          lines.push(current);
          current = [stack.join("")];
        }
        if (part) current.push(part);
      });
    }
  }
  lines.push(current);
  return lines.map((line) => line.filter(Boolean).join(""));
}

type SummaryCategory = "read" | "searched" | "edited" | "ran" | "fetched" | "listed" | "deleted";

function summaryCategory(tool: string): SummaryCategory | null {
  if (/^(read_file|read_file_range|read_active_file|file_info)$/.test(tool)) return "read";
  if (/search/.test(tool)) return "searched";
  if (/^(write_file|append_file|replace_in_file|edit_file_lines)$/.test(tool)) return "edited";
  if (/run_command|terminal|shell/.test(tool)) return "ran";
  if (/^(web_fetch|http_request|open_browser_preview)$/.test(tool)) return "fetched";
  if (/^(list_dir|get_open_files|analyze_project_structure|create_dir)$/.test(tool)) return "listed";
  if (/^(delete_file|delete_dir)$/.test(tool)) return "deleted";
  return null;
}

/** Left connector rail for a trace row: vertical line, curved branch to the icon. */
function TraceRail({ first, last }: { first: boolean; last: boolean }) {
  return (
    <svg
      aria-hidden="true"
      width={28}
      height={32}
      className="pointer-events-none absolute inset-y-0 left-0 h-full flex-none overflow-visible"
    >
      <line x1={12.5} y1={first ? -10 : 0} x2={12.5} y2={10} strokeWidth={1} className="[stroke:var(--border-strong)]" />
      <path d="M12.5 10 Q12.5 16 18.5 16 H28" fill="none" strokeWidth={1} className="[stroke:var(--border-strong)]" />
      {!last && <line x1={12.5} y1={10} x2={12.5} y2="100%" strokeWidth={1} className="[stroke:var(--border-strong)]" />}
    </svg>
  );
}

function toolArgument(item: AgenticActivityType): string {
  if (/^computer_(move|click|scroll)$/.test(item.tool)) {
    const x = item.args.x;
    const y = item.args.y;
    if (typeof x === "number" && typeof y === "number") return `(${x}, ${y})`;
  }
  if (item.tool === "spawn_agents" && Array.isArray(item.args.agents)) {
    const count = item.args.agents.length;
    return `${count} agent${count === 1 ? "" : "s"}`;
  }
  const preferred = ["command", "path", "new_path", "query", "pattern", "url", "app", "key", "text"];
  for (const key of preferred) {
    const value = item.args[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function ToolDetails({ item }: { item: AgenticActivityType }) {
  const args = Object.entries(item.args);
  return (
    <div className="overflow-hidden rounded-lg border border-(--border) bg-[var(--bg-elevated)] font-mono text-[12px] text-[var(--text-secondary)] select-text">
      <div className="max-h-[300px] overflow-auto py-1">
        {args.length > 0 && !/^(read_file|read_file_range|read_active_file)$/.test(item.tool) && (
          <pre className="whitespace-pre-wrap break-words px-3 py-1 text-[11px] leading-[18px] text-[var(--text-muted)]">
            {args.map(([key, value]) => `${key}: ${typeof value === "string" ? value : JSON.stringify(value)}`).join("\n")}
          </pre>
        )}
        <StructuredOutput item={item} />
        {item.error && (
          <pre className="whitespace-pre-wrap break-words px-3 py-1 text-[11px] leading-[18px] text-[var(--danger)]">
            {item.error}
          </pre>
        )}
      </div>
    </div>
  );
}

/** Render web_search hits as clickable links. Falls back to plain text when a
 *  result has no usable http(s) URL (e.g. a bare hostname from an RSS feed). */
function WebSearchResults({ results }: { results: WebSearchResult[] }) {
  const isHttp = (u: string) => /^https?:\/\//i.test(u);
  return (
    <div className="mx-2 my-1 overflow-hidden rounded-lg border border-(--border) bg-(--fill-1)">
      <ol className="">
        {results.map((r, i) => (
          <li key={i} className="px-2.5 py-1.5">
            <div className="flex items-baseline gap-1.5">
              <span className="shrink-0 font-mono text-[10px] text-[var(--text-faint)]">
                {i + 1}.
              </span>
              {isHttp(r.url) ? (
                <a
                  href={r.url}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="truncate text-[11.5px] font-medium text-[var(--accent)] underline underline-offset-2 transition hover:opacity-80"
                  title={r.url}
                >
                  {r.title || r.url}
                </a>
              ) : (
                <span className="truncate text-[11.5px] font-medium text-[var(--text-primary)]">
                  {r.title || r.url}
                </span>
              )}
            </div>
            {r.snippet && (
              <p className="mt-0.5 pl-[18px] text-[10.5px] leading-4 text-[var(--text-muted)]">
                {r.snippet}
              </p>
            )}
            {isHttp(r.url) && (
              <p className="mt-0.5 truncate pl-[18px] font-mono text-[9.5px] text-[var(--text-faint)]">
                {r.url}
              </p>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

function StructuredOutput({ item }: { item: AgenticActivityType }) {
  const { t } = useTranslation();
  const highlighted = useMemo<string[] | null>(() => {
    if (
      !/^(read_file|read_file_range|read_active_file)$/.test(item.tool) ||
      !item.output ||
      item.output.startsWith("[Truncated preview")
    ) {
      return null;
    }
    const lang = languageForPath(item.args.path);
    if (!lang) return null;
    try {
      return highlightedLines(hljs.highlight(item.output.replace(/\n$/, ""), { language: lang }).value);
    } catch {
      return null;
    }
  }, [item.tool, item.args.path, item.output]);
  if (item.tool === "list_dir" && Array.isArray(item.data)) {
    const entries = item.data as FsEntry[];
    return (
      <div className="mx-2 my-1 overflow-hidden rounded-lg border border-(--border) bg-(--fill-1)">
        <table className="w-full text-left text-[11px] font-mono">
          <thead className="bg-(--fill-2) text-[var(--text-muted)]">
            <tr>
              <th className="px-2 py-1 font-medium">{t("activity.colName")}</th>
              <th className="px-2 py-1 font-medium text-right">{t("activity.colSize")}</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e, i) => (
              <tr key={i} className="border-t border-(--border) hover:bg-(--fill-2)">
                <td className="px-2 py-1 text-[var(--text-primary)]">
                  <span className={e.is_dir ? "text-[var(--accent)]" : "text-[var(--text-secondary)]"}>
                    {e.is_dir ? <IoFolder/> : "📄 "}{e.name}
                  </span>
                </td>
                <td className="px-2 py-1 text-right text-[var(--text-faint)]">
                  {e.size ? `${(e.size / 1024).toFixed(1)}KB` : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (item.tool === "web_search" && Array.isArray(item.data) && item.data.length > 0) {
    return <WebSearchResults results={item.data as WebSearchResult[]} />;
  }

  if (item.tool === "spawn_agents" && item.data && typeof item.data === "object") {
    const agents = (
      item.data as {
        agents?: Array<{
          role?: string;
          task?: string;
          ok?: boolean;
          output?: string;
          error?: string;
          rounds?: number;
          desktop?: string;
          tools?: Array<{ name: string; ok: boolean; image?: string }>;
        }>;
      }
    ).agents;
    if (agents && agents.length > 0) {
      return (
        <div className="mx-2 my-1 space-y-1.5">
          {agents.map((agent, i) => (
            <details
              key={i}
              open={i === 0}
              className="overflow-hidden rounded-lg border border-(--border) bg-(--fill-1)"
            >
              <summary className="flex cursor-pointer list-none items-center gap-2 px-2 py-1 text-[11px]">
                <span className={agent.ok ? "text-emerald-500" : "text-[var(--danger)]"}>
                  ●
                </span>
                <span className="shrink-0 font-medium text-[var(--text-primary)]">
                  {agent.role ?? `agent ${i + 1}`}
                </span>
                {agent.desktop && (
                  <span className="shrink-0 rounded bg-(--fill-2) px-1 font-mono text-[9px] text-[var(--accent)]">
                    {agent.desktop}
                  </span>
                )}
                <span className="truncate text-[var(--text-faint)]">{agent.task}</span>
                <span className="ml-auto shrink-0 font-mono text-[9.5px] text-[var(--text-faint)]">
                  {agent.rounds ?? 0}r · {agent.tools?.length ?? 0}t
                </span>
              </summary>
              <div className="border-t border-(--border) px-2 py-1.5">
                {(() => {
                  const shot = [...(agent.tools ?? [])]
                    .reverse()
                    .find((tool) => tool.image)?.image;
                  return shot ? (
                    <img
                      src={shot}
                      alt={`${agent.role ?? "agent"} screenshot`}
                      loading="lazy"
                      className="mb-1.5 block w-full rounded border border-(--border)"
                    />
                  ) : null;
                })()}
                {agent.tools && agent.tools.length > 0 && (
                  <ul className="mb-1.5 space-y-0.5 font-mono text-[9.5px] text-[var(--text-muted)]">
                    {agent.tools.map((tool, j) => (
                      <li key={j} className="truncate">
                        <span className={tool.ok ? "text-emerald-500" : "text-[var(--danger)]"}>
                          {tool.ok ? "✓" : "✗"}
                        </span>{" "}
                        {tool.name}
                      </li>
                    ))}
                  </ul>
                )}
                <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono text-[10.5px] leading-4 text-[var(--text-secondary)]">
                  {agent.ok ? agent.output : agent.error ?? "(no output)"}
                </pre>
              </div>
            </details>
          ))}
        </div>
      );
    }
  }

  if (item.tool === "computer_screenshot" && item.data && typeof item.data === "object") {
    const shot = (
      item.data as {
        screenshot?: {
          thumbUrl?: string;
          path?: string;
          width?: number;
          height?: number;
          pointer?: { x: number; y: number };
        };
      }
    ).screenshot;
    if (shot?.thumbUrl) {
      return (
        <div className="mx-2 my-1 overflow-hidden rounded-lg border border-(--border) bg-(--fill-1)">
          <img
            src={shot.thumbUrl}
            alt="Desktop screenshot"
            loading="lazy"
            className="block w-full"
          />
          <div className="flex items-center gap-2 px-2 py-1 font-mono text-[9.5px] text-[var(--text-faint)]">
            <span className="truncate">{shot.path}</span>
            {shot.width && shot.height && (
              <span className="ml-auto shrink-0">
                {shot.width}×{shot.height}
              </span>
            )}
          </div>
        </div>
      );
    }
  }

  if (!item.output) return null;

  // File reads render as line-numbered code, like the trace preview panel.
  if (/^(read_file|read_file_range|read_active_file)$/.test(item.tool) && !item.output.startsWith("[Truncated preview")) {
    const lines = item.output.replace(/\n$/, "").split("\n");
    const startLine = Number(item.args.start_line ?? 1) || 1;
    if (lines.length > 1 && lines.length <= 2000) {
      return (
        <div className="py-1">
          {lines.map((line, i) => (
            <div key={i} className="flex items-start hover:bg-(--fill-2)">
              <span className="w-11 shrink-0 select-none pr-2.5 text-right text-[10.5px] leading-[18px] tabular-nums text-[var(--text-faint)]">
                {startLine + i}
              </span>
              {highlighted ? (
                <pre
                  className="hljs min-w-0 flex-1 whitespace-pre pr-3 text-[12px] leading-[18px]"
                  dangerouslySetInnerHTML={{ __html: highlighted[i] || " " }}
                />
              ) : (
                <pre className="min-w-0 flex-1 whitespace-pre pr-3 text-[12px] leading-[18px] text-[var(--text-primary)]">{line || " "}</pre>
              )}
            </div>
          ))}
        </div>
      );
    }
  }

  return (
    <pre className="mx-2 my-1 max-h-40 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-(--border) bg-(--fill-1) px-3 py-2 font-mono text-[11px] leading-[18px] text-[var(--text-secondary)]">
      {item.output}
    </pre>
  );
}

export default function AgenticActivity({
  items,
  pending,
  onApprove,
  onDeny,
}: AgenticActivityProps) {
  const { t } = useTranslation();
  const [expandedRows, setExpandedRows] = useState<string[]>([]);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (!pending) return;
    const id = pending.id;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Enter") { e.preventDefault(); onApprove(id); } 
      else if (e.key === "Escape") { e.preventDefault(); onDeny(id); }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [pending, onApprove, onDeny]);

  const toggleRow = (id: string) =>
    setExpandedRows((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]);

  const visible = items;

  const total = visible.length;
  const activeCount = visible.filter((i) => i.status === "running" || i.status === "pending").length;
  const failedCount = visible.filter((i) => i.status === "error" || i.status === "denied").length;
  const isWorking = activeCount > 0 || !!pending;
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- auto-expand while the agent works
    if (isWorking) setExpanded(true);
  }, [isWorking]);
  if (total === 0 && !pending) return null;

  // Header label: counts of finished work by category ("read 2 files ·
  // searched 1 time"), falling back to the active tool / generic wording.
  const catOrder: SummaryCategory[] = [];
  const catCounts = new Map<SummaryCategory, number>();
  for (const item of visible) {
    if (item.status !== "done") continue;
    const cat = summaryCategory(item.tool);
    if (!cat) continue;
    if (!catCounts.has(cat)) catOrder.push(cat);
    catCounts.set(cat, (catCounts.get(cat) ?? 0) + 1);
  }
  const summaryParts = catOrder.map((cat) => {
    const count = catCounts.get(cat) ?? 0;
    const plural = count === 1 ? "" : "s";
    switch (cat) {
      case "read": return t("activity.sumRead", { count, plural });
      case "searched": return t("activity.sumSearched", { count, plural });
      case "edited": return t("activity.sumEdited", { count, plural });
      case "ran": return t("activity.sumRan", { count, plural });
      case "fetched": return t("activity.sumFetched", { count, plural });
      case "listed": return t("activity.sumListed", { count, plural });
      case "deleted": return t("activity.sumDeleted", { count, plural });
    }
  });
  const activeItem =
    visible.find((i) => i.status === "running" || i.status === "approved") ?? null;
  let summary: string;
  if (summaryParts.length > 0) {
    summary = summaryParts.join(" · ");
  } else if (isWorking && activeItem) {
    summary = `${toolName(activeItem.tool)}…`;
  } else if (isWorking) {
    summary = t("activity.working");
  } else {
    summary = t("activity.toolsUsed", { count: total, plural: total === 1 ? "" : "s" });
  }
  const failedSuffix =
    !isWorking && failedCount > 0
      ? ` · ${failedCount} ${t("activity.failed").toLowerCase()}`
      : "";

  return (
    <div className="mt-1 w-full font-sans select-none">
      <button
        type="button"
        onClick={() => setExpanded((value) => !value)}
        aria-expanded={expanded}
        className="group flex w-full cursor-pointer items-center gap-1.5 rounded-xs pr-1 text-left text-[12px] leading-[18px] text-[var(--text-muted)] transition-colors duration-150 hover:text-[var(--text-primary)] focus-visible:ring-2 focus-visible:ring-[var(--border-strong)] focus-visible:outline-none"
        style={{ height: 26 }}
      >
        <span className="relative h-[18px] w-[22px] shrink-0" aria-hidden>
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="absolute size-3.5 text-[var(--text-muted)] transition-transform duration-[140ms] ease-[cubic-bezier(0.23,1,0.32,1)]"
            style={{ left: 5.5, top: 2, transform: `rotate(${expanded ? 0 : -90}deg)` }}
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </span>
        <span className="min-w-0 truncate">
          {isWorking ? (
            <span className="agent-shimmer-text font-medium">{summary}</span>
          ) : (
            <span className="font-medium text-[var(--text-muted)]">
              {summary}
              {failedSuffix && <span className="text-[var(--danger)]">{failedSuffix}</span>}
            </span>
          )}
        </span>
      </button>

      <div
        className={`grid transition-[grid-template-rows,opacity] duration-[140ms] ease-[cubic-bezier(0.23,1,0.32,1)] ${
          expanded ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0 pointer-events-none"
        }`}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="flex flex-col" style={{ paddingTop: 2 }}>
            {visible.map((item, idx) => {
              const open = expandedRows.includes(item.id);
              const hasDetail = !!(item.output || item.error || item.data || item.diff?.length);
              const active = item.status === "running" || item.status === "pending" || item.status === "approved";
              const failed = item.status === "error" || item.status === "denied";
              const arg = toolArgument(item);
              const isFile = FILE_TOOLS.test(item.tool) && !!arg;
              const isFolder = FOLDER_TOOLS.test(item.tool) && !!arg;
              const adds = item.diff?.filter((l) => l.type === "add").length ?? 0;
              const dels = item.diff?.filter((l) => l.type === "del").length ?? 0;
              return (
                <div
                  key={item.id}
                  className="agent-row-in relative flex w-full flex-col"
                  style={{ animationDelay: `${90 + idx * 65}ms` }}
                >
                  <TraceRail first={idx === 0} last={idx === visible.length - 1 && !pending} />
                  <span
                    className="absolute z-[1] flex items-center justify-center"
                    style={{ left: 32, top: 8, width: 16, height: 16 }}
                    title={toolName(item.tool)}
                  >
                    {item.status === "running" ? (
                      <span
                        className="size-3.5 animate-spin rounded-full border-[1.5px] border-(--border)"
                        style={{ borderTopColor: "var(--text-secondary)" }}
                        aria-hidden
                      />
                    ) : (
                      <span className={failed ? "text-[var(--danger)]" : "text-[var(--text-muted)]"}>
                        <ToolIcon tool={item.tool} />
                      </span>
                    )}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col" style={{ marginLeft: 56 }}>
                    <button
                      type="button"
                      onClick={() => hasDetail && toggleRow(item.id)}
                      aria-expanded={hasDetail ? open : undefined}
                      className={`group/chip flex w-full items-center gap-2 text-left ${hasDetail ? "cursor-pointer active:scale-[0.995]" : "cursor-default"}`}
                      style={{ height: 32 }}
                    >
                      {item.tool === "run_command" ? (
                        <CallChip
                          name="bash"
                          argument={arg || "command"}
                          status={failed ? "error" : active ? "running" : "done"}
                          expectedMs={item.durationMs ?? 2500}
                          size={26}
                          showTimer={active}
                          className="max-w-[75%] min-w-0"
                        />
                      ) : (
                        <span
                          className={`flex h-[18px] shrink-0 items-center gap-1.5 text-[12px] font-medium leading-[18px] tracking-tight transition-colors ${
                            failed ? "text-[var(--danger)]" : "text-[var(--text-muted)] group-hover/chip:text-[var(--text-primary)]"
                          }`}
                        >
                          {toolName(item.tool)}
                          {!active && item.durationMs != null && (
                            <span className="font-mono text-[11px] tabular-nums text-[var(--text-faint)] opacity-80">
                              {duration(item.durationMs)}
                            </span>
                          )}
                        </span>
                      )}
                      {arg && isFile && (
                        <span
                          title={arg}
                          className="flex h-[22px] min-w-0 max-w-[55%] shrink items-center gap-1.5 overflow-hidden rounded-[5px] bg-(--fill-2) pl-px pr-1.5 text-[12px] text-[var(--text-secondary)] transition-colors group-hover/chip:bg-(--fill-3)"
                        >
                          <HugeiconsIcon icon={File01Icon} size={12} className="shrink-0" />
                          <span className="truncate">{baseName(arg)}</span>
                        </span>
                      )}
                      {arg && isFolder && (
                        <span
                          title={arg}
                          className="flex h-[22px] min-w-0 max-w-[55%] shrink items-center gap-1.5 overflow-hidden rounded-[5px] bg-(--fill-2) pl-px pr-1.5 text-[12px] text-[var(--text-secondary)] transition-colors group-hover/chip:bg-(--fill-3)"
                        >
                          <HugeiconsIcon icon={Folder01Icon} size={12} className="shrink-0" />
                          <span className="truncate">{baseName(arg)}</span>
                        </span>
                      )}
                      {arg && !isFile && !isFolder && item.tool !== "run_command" && (
                        <span
                          title={arg}
                          className="min-w-0 max-w-[55%] shrink truncate text-[12px] leading-[18px] text-[var(--text-secondary)]"
                        >
                          {arg}
                        </span>
                      )}
                      {(adds > 0 || dels > 0) && (
                        <span className="flex shrink-0 items-center gap-1 font-mono text-[11px] tabular-nums">
                          {adds > 0 && <span className="text-emerald-500">+{adds}</span>}
                          {dels > 0 && <span className="text-rose-500">−{dels}</span>}
                        </span>
                      )}
                      {hasDetail && (
                        <span
                          className="flex size-[18px] shrink-0 items-center justify-center text-[var(--text-muted)] opacity-0 transition-opacity duration-150 group-hover/chip:opacity-100"
                          aria-hidden
                        >
                          <IoChevronForward className={`size-3.5 transition-transform ${open ? "rotate-90" : ""}`} />
                        </span>
                      )}
                    </button>
                    <div
                      className={`grid transition-[grid-template-rows,opacity] duration-[140ms] ease-[cubic-bezier(0.23,1,0.32,1)] ${
                        open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0 pointer-events-none"
                      }`}
                    >
                      <div className="min-h-0 overflow-hidden">
                        <div className="flex min-w-0 flex-col py-1 pr-1" style={{ paddingLeft: 56 }}>
                          <ToolDetails item={item} />
                          {item.diff && item.diff.length > 0 && (
                            <div className="mt-1.5 overflow-hidden rounded-lg border border-(--border) bg-[var(--bg-elevated)]">
                              <div className="max-h-[300px] overflow-auto py-1 font-mono text-[12px] leading-[18px]">
                                {item.diff.map((line, i) => (
                                  <div
                                    key={i}
                                    className="flex items-start gap-2 px-3"
                                    style={
                                      line.type === "add"
                                        ? { backgroundColor: "color-mix(in srgb, var(--success) 10%, transparent)" }
                                        : line.type === "del"
                                          ? { backgroundColor: "color-mix(in srgb, var(--danger) 10%, transparent)" }
                                          : undefined
                                    }
                                  >
                                    <span className="w-3 shrink-0 select-none text-center opacity-60">
                                      {line.type === "add" ? "+" : line.type === "del" ? "−" : " "}
                                    </span>
                                    <span
                                      className={`whitespace-pre-wrap break-all ${
                                        line.type === "add"
                                          ? "text-[var(--success)]"
                                          : line.type === "del"
                                            ? "text-[var(--danger)]"
                                            : "text-[var(--text-muted)]"
                                      }`}
                                    >
                                      {line.text}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          {pending && (
            <div className="py-2 pl-[56px] pr-1 [zoom:0.82]">
              <AgentGate
                title={t("activity.waitingToUse", { tool: toolName(pending.tool) })}
                description="Allow once or for this session."
                defaultScope="once"
                width={320}
                radius={18}
                folderColor="var(--warning)"
                surfaceColor="var(--bg-elevated)"
                color="var(--text-primary)"
                onDecision={(decision, scope) => {
                  if (decision === "allow") onApprove(pending.id, scope);
                  else if (decision === "deny") onDeny(pending.id);
                }}
              />
            </div>
          )}
          </div>
        </div>
      </div>
    </div>
  );
}
