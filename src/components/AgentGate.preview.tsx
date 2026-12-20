import { useState, type ReactNode } from "react";
import AgentGate, { type AccessDecision, type AccessScope } from "./AgentGate";

function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="rounded-lg border border-(--border) bg-(--fill-0) px-4 py-3">
      <p className="m-0 text-[10.5px] font-medium uppercase tracking-wide text-[var(--text-faint)]">
        {title}
      </p>
      <div className="mt-2">{children}</div>
      {hint && (
        <p className="m-0 mt-2 font-mono text-[10px] text-[var(--text-faint)]">{hint}</p>
      )}
    </div>
  );
}

export default function AgentGatePreview() {
  const [decision, setDecision] = useState<AccessDecision>(null);
  const [scope, setScope] = useState<AccessScope>("once");

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-6 py-10 text-[var(--text-primary)]">
      <p className="m-0 text-[12px] leading-5 text-[var(--text-muted)]">
        Permission card shown before the agent runs a destructive tool. Pick a
        scope, then Allow or Deny. The same component powers the pending-approval
        row in the activity feed.
      </p>

      <Section title="Interactive" hint="controlled decision + scope">
        <AgentGate
          title="Allow run_command?"
          description="The agent wants to run: npm test"
          decision={decision}
          defaultScope={scope}
          onScopeChange={setScope}
          onDecision={(next, nextScope) => {
            setDecision(next);
            setScope(nextScope);
          }}
          width={360}
        />
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <p className="m-0 font-mono text-[11px] text-(--text-muted)">
            decision: {decision ?? "null"} · scope: {scope}
          </p>
          <button
            type="button"
            onClick={() => setDecision(null)}
            className="rounded-md bg-(--fill-1) px-2.5 py-1 text-[11px] text-[var(--text-secondary)] transition hover:bg-(--fill-2) hover:text-[var(--text-primary)]"
          >
            Reset
          </button>
        </div>
      </Section>

      <Section title="No scope selector" hint="showScope={false}">
        <AgentGate
          title="Allow write_file?"
          description="Overwrite src/index.ts with the generated content?"
          showScope={false}
          width={360}
        />
      </Section>

      <Section title="Denied state" hint='decision="deny"'>
        <AgentGate
          title="Allow computer_click?"
          description="Click at (420, 318) on the shared desktop"
          decision="deny"
          width={360}
        />
      </Section>

      <Section title="In the activity feed" hint="pending approval inside the chat stream">
        <div className="rounded-xl bg-(--fill-0) p-3">
          <div className="flex items-center gap-2 text-[12px] text-[var(--text-secondary)]">
            <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--warning)]" />
            Waiting to use Bash
          </div>
          <div className="mt-2 pl-[56px]">
            <AgentGate
              title="Allow run_command?"
              description="npm run build"
              width={348}
              folderColor="var(--warning)"
              surfaceColor="var(--bg-elevated)"
              color="var(--text-primary)"
            />
          </div>
        </div>
      </Section>
    </div>
  );
}
