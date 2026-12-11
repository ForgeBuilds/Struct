/*
 * Source-control sidebar for the IDE. Shells out to git through the native
 * command bridge (the same one the agent's git tools use), so it needs no
 * extra dependencies: branch, working-tree status, stage/unstage, commit.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  IoAddOutline,
  IoGitBranchOutline,
  IoRefreshOutline,
  IoRemoveOutline,
} from "react-icons/io5";
import { invoke } from "../native";

interface RunResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

interface Change {
  path: string;
  /** Porcelain status code, e.g. " M", "??", "A ". */
  code: string;
}

const quote = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`;

export interface GitPanelProps {
  root: string | null;
  onOpenFile: (path: string) => void;
}

export function GitPanel({ root, onOpenFile }: GitPanelProps) {
  const [branch, setBranch] = useState<string | null>(null);
  const [changes, setChanges] = useState<Change[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const run = useCallback(
    async (command: string): Promise<RunResult | null> => {
      if (!root) return null;
      try {
        return await invoke<RunResult>("run_command", { command, cwd: root });
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        return null;
      }
    },
    [root],
  );

  /** Run git and parse the repo state. No state updates, so effects can await it. */
  const fetchRepoState = useCallback(async () => {
    if (!root) return null;
    const status = await run(`git ${quote("status")} ${quote("--porcelain=v1")}`);
    const branchResult = await run(`git ${quote("branch")} ${quote("--show-current")}`);
    if (!status) return null;
    if (status.exitCode !== 0) {
      return {
        error: status.stderr.trim() || "Not a git repository",
        changes: [] as Change[],
        branch: null,
      };
    }
    const parsed: Change[] = [];
    for (const line of status.stdout.split("\n")) {
      if (line.length < 4) continue;
      const code = line.slice(0, 2);
      let path = line.slice(3);
      // Renames read "R  old -> new": follow the new name.
      const arrow = path.indexOf(" -> ");
      if (arrow !== -1) path = path.slice(arrow + 4);
      parsed.push({ path, code });
    }
    return {
      error: null,
      changes: parsed,
      branch: branchResult && branchResult.exitCode === 0 ? branchResult.stdout.trim() || null : null,
    };
  }, [root, run]);

  const applyRepoState = useCallback(
    (state: Awaited<ReturnType<typeof fetchRepoState>>) => {
      if (!state) return;
      setError(state.error);
      setChanges(state.changes);
      setBranch(state.branch);
    },
    [],
  );

  const refresh = useCallback(async () => {
    setBusy(true);
    const state = await fetchRepoState();
    setBusy(false);
    applyRepoState(state);
  }, [fetchRepoState, applyRepoState]);

  useEffect(() => {
    void (async () => {
      const state = await fetchRepoState();
      applyRepoState(state);
    })();
  }, [fetchRepoState, applyRepoState]);

  const staged = useMemo(
    () => changes.filter((change) => change.code[0] !== " " && change.code !== "??"),
    [changes],
  );
  const unstaged = useMemo(
    () => changes.filter((change) => change.code[1] !== " " || change.code === "??"),
    [changes],
  );

  const mutate = async (command: string, path: string) => {
    const relative = root && path.startsWith(root) ? path.slice(root.length + 1) : path;
    setBusy(true);
    const result = await run(command.replace("$FILE", quote(relative)));
    setBusy(false);
    if (result && result.exitCode !== 0) setError(result.stderr.trim() || "git failed");
    await refresh();
  };

  const commit = async () => {
    if (!message.trim()) return;
    setBusy(true);
    setNotice(null);
    const result = await run(`git ${quote("commit")} -m ${quote(message.trim())}`);
    setBusy(false);
    if (!result) return;
    if (result.exitCode === 0) {
      setMessage("");
      setNotice(result.stdout.trim().split("\n")[0] ?? "Committed");
      await refresh();
    } else {
      setError(result.stderr.trim() || result.stdout.trim() || "Commit failed");
    }
  };

  const row = (change: Change, action: "stage" | "unstage") => {
    const name = change.path.split(/[\\/]/).pop() ?? change.path;
    const dir = change.path.slice(0, Math.max(0, change.path.length - name.length)).replace(/[\\/]$/, "");
    return (
      <div
        key={`${action}:${change.code}:${change.path}`}
        className="group flex items-center gap-1.5 rounded px-1.5 py-[3px] text-[12px] text-[var(--text-secondary)] hover:bg-(--fill-1)"
      >
        <button
          type="button"
          onClick={() => onOpenFile(`${root ?? ""}/${change.path}`.replace(/\/+/g, "/"))}
          title={`${change.path}${dir ? ` (${dir})` : ""}`}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
        >
          <span className="w-4 shrink-0 text-center font-mono text-[10px] font-semibold text-[var(--text-muted)]">
            {change.code.trim() || "M"}
          </span>
          <span className="truncate">{name}</span>
          {dir && <span className="truncate text-[10px] text-[var(--text-faint)]">{dir}</span>}
        </button>
        <button
          type="button"
          title={action === "stage" ? "Stage change" : "Unstage change"}
          aria-label={action === "stage" ? "Stage change" : "Unstage change"}
          onClick={() =>
            mutate(
              action === "stage" ? `git ${quote("add")} -- $FILE` : `git ${quote("restore")} --staged -- $FILE`,
              change.path,
            )
          }
          className="shrink-0 rounded p-0.5 text-[var(--text-muted)] opacity-0 transition-opacity hover:bg-(--fill-2) hover:text-[var(--text-primary)] group-hover:opacity-100"
        >
          {action === "stage" ? <IoAddOutline size={13} /> : <IoRemoveOutline size={13} />}
        </button>
      </div>
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-1 px-2.5 pb-1.5 pt-2">
        <span className="flex min-w-0 flex-1 items-center gap-1 truncate text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[var(--text-muted)]">
          <IoGitBranchOutline size={12} className="shrink-0" />
          <span className="truncate">{branch ?? "Source Control"}</span>
        </span>
        <button
          type="button"
          title="Refresh source control"
          aria-label="Refresh source control"
          onClick={() => void refresh()}
          className="rounded p-1 text-[var(--text-muted)] transition-colors hover:bg-(--fill-1) hover:text-[var(--text-primary)]"
        >
          <IoRefreshOutline size={13} />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
        {!root && <p className="px-2 py-2 text-[12px] text-[var(--text-muted)]">No folder open.</p>}
        {error && (
          <p className="px-2 py-1.5 text-[11.5px] leading-4 text-[var(--danger)]">
            {error.includes("outside Electron") ? "Source control runs in the desktop app." : error}
          </p>
        )}
        {staged.length > 0 && (
          <>
            <p className="px-1.5 pb-0.5 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              Staged changes
            </p>
            {staged.map((change) => row(change, "unstage"))}
          </>
        )}
        {unstaged.length > 0 && (
          <>
            <p className="px-1.5 pb-0.5 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              Changes
            </p>
            {unstaged.map((change) => row(change, "stage"))}
          </>
        )}
        {root && !busy && !error && changes.length === 0 && (
          <p className="px-2 py-2 text-[12px] text-[var(--text-muted)]">Working tree clean.</p>
        )}
        {busy && <p className="px-2 py-1 text-[11px] text-[var(--text-muted)]">Working…</p>}
      </div>

      {root && changes.length > 0 && (
        <div className="shrink-0 border-t border-(--border) p-2">
          <textarea
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            placeholder="Commit message"
            aria-label="Commit message"
            rows={2}
            className="w-full resize-none rounded-md border border-(--border) bg-(--fill-1) px-2 py-1.5 text-[11.5px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-faint)] focus:border-(--border-strong)"
          />
          <button
            type="button"
            onClick={() => void commit()}
            disabled={!message.trim() || busy}
            className="mt-1.5 w-full rounded-md bg-(--accent) px-2 py-1 text-[11.5px] font-medium text-(--on-accent) transition-opacity disabled:opacity-40"
          >
            Commit{staged.length ? ` ${staged.length} file${staged.length === 1 ? "" : "s"}` : ""}
          </button>
          {notice && <p className="mt-1 text-[10.5px] text-[var(--success)]">{notice}</p>}
        </div>
      )}
    </div>
  );
}

export default GitPanel;
