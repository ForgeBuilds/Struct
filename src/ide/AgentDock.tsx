/*
 * Compact agent dock for the IDE window.
 *
 * The IDE does not need the whole chat surface: this dock reuses the same
 * App state (messages, activities, approvals) and hosts the real Struct
 * PromptBar (passed in as `composer`). It is resizable by dragging its left
 * edge, and collapses to a thin rail when the editor needs the space.
 */
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  IoChevronBackOutline,
  IoChevronForwardOutline,
  IoCodeSlashOutline,
} from "react-icons/io5";
import Markdown from "../components/Markdown";
import AgenticActivity from "../components/AgenticActivity";
import type { AgenticActivity as AgenticActivityType } from "../agentic";
import type { Message } from "../types";
import ResizeHandle from "./ResizeHandle";

const DOCK_MIN = 320;
const DOCK_MAX = 640;

export interface AgentDockProps {
  messages: Message[];
  activities: AgenticActivityType[];
  loading: boolean;
  error: string | null;
  pendingApproval: AgenticActivityType | null;
  onApprove: (id: string) => void;
  onDeny: (id: string) => void;
  /** The real Struct PromptBar, built by App with all its handlers. */
  composer: ReactNode;
}

export function AgentDock({
  messages,
  activities,
  loading,
  error,
  pendingApproval,
  onApprove,
  onDeny,
  composer,
}: AgentDockProps) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [width, setWidth] = useState(() => {
    const saved = Number(localStorage.getItem("struct.ide.dockWidth"));
    return saved >= DOCK_MIN && saved <= DOCK_MAX ? saved : 400;
  });
  const visible = messages.filter((msg) => msg.role === "user" || msg.role === "assistant");

  // Follow the newest message / tool row.
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, activities, loading]);

  const resize = (delta: number) =>
    setWidth((current) => {
      // The handle sits on the dock's left edge: dragging right shrinks it.
      const next = Math.min(DOCK_MAX, Math.max(DOCK_MIN, current - delta));
      localStorage.setItem("struct.ide.dockWidth", String(next));
      return next;
    });

  return (
    <div className="flex min-h-0 shrink-0">
      {!collapsed && <ResizeHandle orientation="vertical" onResize={resize} />}
      <aside
        aria-label="Agent dock"
        style={{ width: collapsed ? 36 : `min(${width}px, 62vw)` }}
        className="flex min-h-0 flex-col overflow-hidden border-l border-(--ide-border) bg-(--ide-sidebar) transition-[width] duration-150 ease-out"
      >
        {collapsed ? (
          <div className="flex flex-1 flex-col items-center py-2">
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              title="Expand agent dock"
              aria-label="Expand agent dock"
              className="rounded p-1.5 text-[var(--text-muted)] transition-colors hover:bg-(--fill-1) hover:text-[var(--text-primary)]"
            >
              <IoChevronBackOutline size={13} />
            </button>
            <span className="mt-2 select-none text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--text-faint)] [writing-mode:vertical-rl]">
              Agent
            </span>
            {loading && <span className="mt-2 h-1.5 w-1.5 rounded-full bg-(--accent)" aria-hidden />}
          </div>
        ) : (
          <>
            <header className="flex h-9 shrink-0 items-center gap-2 border-b border-(--ide-border) pl-3 pr-1">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--success)]" aria-hidden />
              <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#bbbbbb]">
                Agent
              </span>
              <span className="ml-auto flex items-center gap-1">
                {loading && <span className="text-[10px] text-[var(--text-faint)]">working…</span>}
                <button
                  type="button"
                  onClick={() => setCollapsed(true)}
                  title="Collapse agent dock"
                  aria-label="Collapse agent dock"
                  className="rounded p-1 text-[var(--text-muted)] transition-colors hover:bg-(--fill-1) hover:text-[var(--text-primary)]"
                >
                  <IoChevronForwardOutline size={12} />
                </button>
              </span>
            </header>

            <div ref={listRef} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3.5 py-3.5">
              {visible.length === 0 && (
                <div className="flex h-full flex-col items-center justify-center gap-2 px-3 text-center">
                  <IoCodeSlashOutline size={26} className="text-[var(--text-faint)]" />
                  <p className="text-[12px] font-medium text-[var(--text-secondary)]">Agent ready</p>
                  <p className="text-[11px] leading-4 text-[var(--text-muted)]">
                    Ask about the workspace, edit files, or run commands. The active editor file is
                    shared with the agent automatically.
                  </p>
                </div>
              )}

              {visible.map((msg) => {
                // Index in the full message list, used to line tools up with replies.
                const index = messages.indexOf(msg);
                const isLast = index === messages.length - 1;
                const items = activities.filter((item) => item.messageIndex === index);
                const pending = pendingApproval?.messageIndex === index ? pendingApproval : null;

                if (msg.role === "user") {
                  return (
                    <div key={index} className="flex justify-end">
                      <div className="max-w-[92%] whitespace-pre-wrap break-words rounded-xl rounded-br-sm bg-(--fill-2) px-2.5 py-1.5 text-[12px] leading-[18px] text-[var(--text-primary)]">
                        {msg.content}
                      </div>
                    </div>
                  );
                }

                const thinking =
                  loading && isLast && !msg.content.trim() && items.length === 0 && !pending;
                return (
                  <div key={index} className="min-w-0">
                    {thinking ? (
                      <span className="agent-shimmer-text text-[12px] font-medium">Thinking…</span>
                    ) : (
                      <div className="text-[12.5px] leading-[1.65] text-[var(--text-primary)]">
                        <Markdown content={msg.content} />
                        {loading && isLast && <span className="stream-caret" aria-hidden />}
                      </div>
                    )}
                    <AgenticActivity
                      items={items}
                      pending={pending}
                      onApprove={onApprove}
                      onDeny={onDeny}
                    />
                  </div>
                );
              })}
            </div>

            {error && (
              <div className="shrink-0 px-2.5 pb-1.5">
                <div className="max-h-24 overflow-y-auto rounded-md border border-red-500/20 bg-red-500/[0.08] px-2 py-1.5 text-[11px] leading-4 text-[var(--danger)]">
                  {error}
                </div>
              </div>
            )}

            <footer className="shrink-0 border-t border-(--ide-border) px-2.5 pb-2.5 pt-2">
              {composer}
            </footer>
          </>
        )}
      </aside>
    </div>
  );
}

export default AgentDock;
