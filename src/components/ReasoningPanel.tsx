/*
 * Collapsible view of the agent's reasoning.
 *
 * It is rendered *above* the tool activity feed, never inside it: collapsing
 * the reasoning still leaves the live tool rows visible, so a long think never
 * makes the chat look static.
 */
import { useEffect, useState } from "react";
import { useTranslation } from "../i18n";

interface ReasoningPanelProps {
  /** Accumulated narration from finished tool rounds. */
  text?: string;
  /** True while the agent is still running, so the header shimmers. */
  live?: boolean;
}

function LiveDots() {
  return (
    <span className="flex items-center gap-1" aria-hidden>
      {[0, 1, 2].map((index) => (
        <span
          key={index}
          className="thinking-dot"
          style={{ animationDelay: `${index * 160}ms` }}
        />
      ))}
    </span>
  );
}

export default function ReasoningPanel({ text, live = false }: ReasoningPanelProps) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(live);

  useEffect(() => {
    // Follow the agent while it works; once it stops, keep the user's choice.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- auto-expand while the agent works
    if (live) setExpanded(true);
  }, [live]);

  const body = text?.trim() ?? "";
  if (!live && !body) return null;

  const firstLine = body.split("\n").find((line) => line.trim())?.trim() ?? "";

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
        <span className="flex min-w-0 items-center gap-1.5 truncate">
          {live && !body ? (
            <span className="agent-shimmer-text font-medium">{t("app.thinking")}</span>
          ) : (
            <span className="font-medium text-[var(--text-muted)]">
              {t("activity.reasoning")}
            </span>
          )}
          {!expanded && firstLine && (
            <span className="min-w-0 truncate text-[var(--text-faint)]">{firstLine}</span>
          )}
        </span>
        {live && <LiveDots />}
      </button>

      <div
        className={`grid transition-[grid-template-rows,opacity] duration-[140ms] ease-[cubic-bezier(0.23,1,0.32,1)] ${
          expanded ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0 pointer-events-none"
        }`}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="ml-[10px] border-l border-(--border-strong) py-1 pl-3 pr-1">
            {body ? (
              <p className="whitespace-pre-wrap break-words text-[12px] leading-[18px] text-[var(--text-muted)]">
                {body}
              </p>
            ) : (
              <span className="text-[12px] leading-[18px] text-[var(--text-faint)]">
                {t("app.thinking")}…
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
