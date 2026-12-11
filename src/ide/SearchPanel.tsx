/*
 * Workspace search for the IDE sidebar. Content search runs through the
 * native fs bridge (ripgrep-less recursive scan in the main process), so it
 * works offline and respects the same skip list as the agent's search tool.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { IoSearchOutline } from "react-icons/io5";
import { invoke } from "../native";

interface SearchHit {
  path: string;
  line: number;
  text: string;
}

export interface SearchPanelProps {
  root: string | null;
  onOpenFile: (path: string, line?: number) => void;
}

export function SearchPanel({ root, onOpenFile }: SearchPanelProps) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);

  const runSearch = useCallback(
    async (text: string) => {
      const request = ++requestRef.current;
      if (!root || text.trim().length < 2) {
        setHits([]);
        setBusy(false);
        return;
      }
      setBusy(true);
      setError(null);
      try {
        const raw = await invoke<string[]>("fs_search_files", {
          path: root,
          pattern: text,
          content: true,
        });
        if (request !== requestRef.current) return;
        const parsed: SearchHit[] = [];
        for (const line of raw) {
          const match = /^(.*?):(\d+): (.*)$/.exec(line);
          if (!match) continue;
          parsed.push({ path: match[1], line: Number(match[2]), text: match[3] });
        }
        setHits(parsed);
      } catch (e) {
        if (request === requestRef.current) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (request === requestRef.current) setBusy(false);
      }
    },
    [root],
  );

  // Debounced live search.
  useEffect(() => {
    const timer = window.setTimeout(() => void runSearch(query), 350);
    return () => window.clearTimeout(timer);
  }, [query, runSearch]);

  const byFile = new Map<string, SearchHit[]>();
  for (const hit of hits) {
    const list = byFile.get(hit.path) ?? [];
    list.push(hit);
    byFile.set(hit.path, list);
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="px-2.5 pb-1.5 pt-2">
        <div className="flex items-center gap-1.5 rounded-md border border-(--border) bg-(--fill-1) px-2 py-1 focus-within:border-(--border-strong)">
          <IoSearchOutline size={13} className="shrink-0 text-[var(--text-muted)]" />
          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search in files…"
            aria-label="Search in files"
            className="min-w-0 flex-1 bg-transparent text-[12px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-faint)]"
          />
        </div>
        <p className="mt-1.5 px-0.5 text-[10.5px] text-[var(--text-muted)]">
          {busy
            ? "Searching…"
            : hits.length
              ? `${hits.length} result${hits.length === 1 ? "" : "s"} in ${byFile.size} file${byFile.size === 1 ? "" : "s"}`
              : query.trim().length >= 2
                ? "No matches"
                : "Type at least 2 characters"}
        </p>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
        {error && (
          <p className="px-1.5 py-2 text-[11.5px] leading-4 text-[var(--text-muted)]">
            {error.includes("outside Electron") ? "Search runs in the desktop app." : error}
          </p>
        )}
        {[...byFile.entries()].map(([file, fileHits]) => {
          const name = file.split(/[\\/]/).pop() ?? file;
          const rel = root && file.startsWith(root) ? file.slice(root.length + 1) : file;
          return (
            <div key={file} className="mb-1">
              <button
                type="button"
                onClick={() => onOpenFile(file, fileHits[0].line)}
                title={file}
                className="flex w-full items-center gap-1.5 rounded px-1.5 py-[3px] text-left text-[11.5px] font-medium text-[var(--text-secondary)] hover:bg-(--fill-1)"
              >
                <span className="truncate">{name}</span>
                <span className="truncate text-[10px] font-normal text-[var(--text-faint)]">{rel}</span>
                <span className="ml-auto shrink-0 rounded bg-(--fill-2) px-1 text-[9.5px] tabular-nums text-[var(--text-muted)]">
                  {fileHits.length}
                </span>
              </button>
              {fileHits.slice(0, 8).map((hit) => (
                <button
                  key={`${hit.path}:${hit.line}`}
                  type="button"
                  onClick={() => onOpenFile(hit.path, hit.line)}
                  className="flex w-full items-baseline gap-2 rounded py-[2px] pl-4 pr-1.5 text-left text-[11px] text-[var(--text-muted)] hover:bg-(--fill-1) hover:text-[var(--text-secondary)]"
                >
                  <span className="shrink-0 tabular-nums text-[10px] text-[var(--text-faint)]">{hit.line}</span>
                  <span className="truncate font-mono text-[10.5px]">{hit.text || " "}</span>
                </button>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default SearchPanel;
