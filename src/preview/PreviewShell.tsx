import { useState, type ComponentType } from "react";

export interface PreviewEntry {
  /** File name without the `.preview.tsx` suffix, e.g. "QNA". */
  name: string;
  /** Source path, shown so you know which file you are looking at. */
  path: string;
  Component: ComponentType;
}

interface PreviewShellProps {
  previews: PreviewEntry[];
}

/**
 * Minimal harness for rendering one component at a time.
 *
 * Pick a preview from the sidebar, or deep-link straight to it:
 *   http://localhost:5174/preview.html?c=QNA
 */
export default function PreviewShell({ previews }: PreviewShellProps) {
  const [selected, setSelected] = useState<string | null>(
    () => new URLSearchParams(window.location.search).get("c"),
  );

  const current = previews.find((preview) => preview.name === selected);

  const choose = (name: string | null) => {
    setSelected(name);
    const url = new URL(window.location.href);
    if (name) url.searchParams.set("c", name);
    else url.searchParams.delete("c");
    window.history.replaceState(null, "", url);
  };

  if (current) {
    const Preview = current.Component;
    return (
      <div className="min-h-screen bg-[var(--bg-base)] text-[var(--text-primary)]">
        <header className="flex items-center gap-3 border-b border-[var(--border)] px-4 py-2 text-[12px]">
          <button
            type="button"
            onClick={() => choose(null)}
            className="shrink-0 whitespace-nowrap rounded px-2 py-1 text-[var(--text-muted)] transition hover:bg-[var(--fill-2)] hover:text-[var(--text-primary)]"
          >
            ← All previews
          </button>
          <span className="font-medium">{current.name}</span>
          <span className="truncate font-mono text-[10.5px] text-[var(--text-faint)]">
            {current.path}
          </span>
        </header>
        <main className="mx-auto max-w-4xl p-6">
          <Preview />
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg-base)] p-8 text-[var(--text-primary)]">
      <h1 className="m-0 text-[16px] font-semibold">Test ui components here</h1>
      <p className="mt-1 text-[12px] text-[var(--text-muted)]">
        Every <code className="font-mono">*.preview.tsx</code> file under{" "}
        <code className="font-mono">src/</code> or{" "}
        <code className="font-mono">components/</code> shows up here.
      </p>
      {previews.length === 0 ? (
        <p className="mt-6 text-[12.5px] text-[var(--text-secondary)]">
          No previews yet. Create one next to the component, e.g.{" "}
          <code className="font-mono">src/utils/QNA.preview.tsx</code>, exporting
          a default component.
        </p>
      ) : (
        <ul className="mt-6 space-y-1.5">
          {previews.map((preview) => (
            <li key={preview.name}>
              <button
                type="button"
                onClick={() => choose(preview.name)}
                className="flex w-full items-baseline gap-3 rounded-lg border border-[var(--border)] px-3 py-2 text-left transition hover:border-[var(--border-strong)] hover:bg-[var(--fill-1)]"
              >
                <span className="text-[12.5px] font-medium">{preview.name}</span>
                <span className="truncate font-mono text-[10.5px] text-[var(--text-faint)]">
                  {preview.path}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
