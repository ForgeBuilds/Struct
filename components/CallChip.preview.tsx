import CallChip, { type CallChipStatus } from "./CallChip";

const STATUSES: CallChipStatus[] = ["idle", "running", "done", "error"];

export default function CallChipPreview() {
  return (
    <div className="flex flex-col items-start gap-5 p-8 text-[var(--text-primary)]">
      {STATUSES.map((status, index) => (
        <CallChip
          key={status}
          name={status === "running" ? "bash" : status === "error" ? "npm run build" : "read_file"}
          argument={status === "running" ? "npm test" : status === "error" ? "exit code 1" : "src/App.tsx"}
          status={status}
          expectedMs={2500}
          showTimer={status === "running"}
          size={34 + index * 2}
        />
      ))}
    </div>
  );
}
