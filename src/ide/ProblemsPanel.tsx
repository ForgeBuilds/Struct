/*
 * Problems panel: aggregates Monaco markers (TypeScript/JSON/CSS diagnostics)
 * for every open model inside the workspace and jumps to the offending line
 * on click.
 */
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { IoAlertCircleOutline, IoAlertOutline, IoCheckmarkCircleOutline, IoInformationCircleOutline } from "react-icons/io5";
import { monaco } from "./monacoSetup";

interface Problem {
  path: string;
  line: number;
  column: number;
  message: string;
  severity: number;
}

const SEVERITY_META: Record<number, { icon: ReactNode; color: string; label: string }> = {
  8: { icon: <IoAlertCircleOutline size={13} />, color: "#ef4444", label: "Error" },
  4: { icon: <IoAlertOutline size={13} />, color: "#f59e0b", label: "Warning" },
  2: { icon: <IoInformationCircleOutline size={13} />, color: "#3b82f6", label: "Info" },
  1: { icon: <IoInformationCircleOutline size={13} />, color: "#a3a3a3", label: "Hint" },
};

function uriToPath(uri: monaco.Uri): string | null {
  if (uri.scheme !== "file") return null;
  return decodeURIComponent(uri.path.slice(uri.path.indexOf("/") + 1));
}

export interface ProblemsPanelProps {
  root: string | null;
  onOpenFile: (path: string, line?: number) => void;
}

export function ProblemsPanel({ root, onOpenFile }: ProblemsPanelProps) {
  const [problems, setProblems] = useState<Problem[]>([]);

  useEffect(() => {
    const collect = () => {
      const all = monaco.editor.getModelMarkers({});
      const next: Problem[] = [];
      for (const marker of all) {
        const path = uriToPath(marker.resource);
        if (!path) continue;
        if (root && !path.startsWith(root)) continue;
        next.push({
          path,
          line: marker.startLineNumber,
          column: marker.startColumn,
          message: marker.message,
          severity: marker.severity,
        });
      }
      next.sort((a, b) =>
        a.path === b.path ? a.line - b.line : a.path.localeCompare(b.path),
      );
      setProblems(next);
    };
    collect();
    const subscription = monaco.editor.onDidChangeMarkers(() => collect());
    return () => subscription.dispose();
  }, [root]);

  const counts = { errors: 0, warnings: 0 };
  for (const problem of problems) {
    if (problem.severity === 8) counts.errors++;
    else if (problem.severity === 4) counts.warnings++;
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#161616]">
      <div className="flex shrink-0 items-center gap-3 border-b border-(--border) px-2.5 py-1 text-[10.5px] uppercase tracking-[0.08em] text-[var(--text-muted)]">
        <span className="font-semibold">Problems</span>
        <span className="tabular-nums" style={{ color: counts.errors ? "#ef4444" : undefined }}>
          {counts.errors} error{counts.errors === 1 ? "" : "s"}
        </span>
        <span className="tabular-nums" style={{ color: counts.warnings ? "#f59e0b" : undefined }}>
          {counts.warnings} warning{counts.warnings === 1 ? "" : "s"}
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto py-1">
        {problems.length === 0 ? (
          <p className="flex items-center gap-1.5 px-3 py-2 text-[11.5px] text-[var(--text-muted)]">
            <IoCheckmarkCircleOutline size={13} className="text-[var(--success)]" />
            No problems detected in open files.
          </p>
        ) : (
          problems.map((problem, index) => {
            const meta = SEVERITY_META[problem.severity] ?? SEVERITY_META[1];
            const name = problem.path.split(/[\\/]/).pop() ?? problem.path;
            return (
              <button
                key={`${problem.path}:${problem.line}:${problem.column}:${index}`}
                type="button"
                onClick={() => onOpenFile(problem.path, problem.line)}
                title={`${problem.path}:${problem.line}:${problem.column}`}
                className="flex w-full items-start gap-2 px-2.5 py-1 text-left text-[11.5px] leading-4 text-[var(--text-secondary)] hover:bg-(--fill-1)"
              >
                <span className="mt-[1px] shrink-0" style={{ color: meta.color }}>
                  {meta.icon}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{problem.message}</span>
                  <span className="block truncate text-[10px] text-[var(--text-faint)]">
                    {name} [{problem.line}, {problem.column}]
                  </span>
                </span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}

export default ProblemsPanel;
