import PROM from "./promot";

/** Isolated mount for promot.tsx; the main application never imports this. */
export default function PromotPreview() {
  return (
    <div className="mx-auto w-full max-w-[430px]">
      <div className="mb-2 text-[11px] text-[var(--text-muted)]">
        Live preview · src/components/promot.tsx
      </div>
      <div className="min-h-[420px] overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-base)] p-4">
        <PROM isOpen onClose={() => {}} />
      </div>
    </div>
  );
}
