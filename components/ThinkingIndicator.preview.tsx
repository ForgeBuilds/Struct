import type { ReactNode } from "react";
import ThinkingIndicator from "./ThinkingIndicator";

function Row({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--fill-1)] px-4 py-3">
      <p className="m-0 text-[10.5px] font-medium uppercase tracking-wide text-[var(--text-faint)]">
        {title}
      </p>
      <div className="mt-2 text-[var(--text-secondary)]">{children}</div>
      {hint && (
        <p className="m-0 mt-2 font-mono text-[10px] text-[var(--text-faint)]">{hint}</p>
      )}
    </div>
  );
}

export default function ThinkingIndicatorPreview() {
  return (
    <div className="space-y-3">
      <p className="m-0 text-[12px] text-[var(--text-muted)]">
        The dots are a live wave animation — leave this open for a second rather
        than judging a single frame.
      </p>

      <Row title="Default" hint='<ThinkingIndicator />  →  label falls back to t("app.thinking")'>
        <ThinkingIndicator />
      </Row>

      <Row title="Custom label" hint='label="Compiling the project"'>
        <ThinkingIndicator label="Compiling the project" />
      </Row>

      <Row title="Dots only" hint='label=""'>
        <ThinkingIndicator label="" />
      </Row>

      <Row title="Accent color" hint='className="text-[var(--accent)]"'>
        <ThinkingIndicator className="text-[var(--accent)]" />
      </Row>

      <Row title="Success color" hint='className="text-[var(--success)]"'>
        <ThinkingIndicator label="Done" className="text-[var(--success)]" />
      </Row>

      <Row title="In a chat bubble" hint="how it looks in the message stream">
        <div className="flex items-start gap-2 rounded-xl bg-[var(--fill-2)] px-3 py-2">
          <ThinkingIndicator label="Reading files…" />
        </div>
        <div className="mt-2 flex items-start gap-2 rounded-xl bg-[var(--fill-2)] px-3 py-2 text-[13px] leading-6">
          <ThinkingIndicator label="" />
          <span>Let me check how the router is wired up…</span>
        </div>
      </Row>

      <Row title="Next to real text" hint="inline alignment check">
        <p className="m-0 text-[13px] leading-6">
          Working on it <ThinkingIndicator label="now" className="align-middle" />
        </p>
      </Row>
    </div>
  );
}
