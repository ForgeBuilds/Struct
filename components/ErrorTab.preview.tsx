import { useState } from "react";
import ErrorTab from "./ErrorTab";

export default function ErrorTabPreview() {
  const [open, setOpen] = useState(true);
  return (
    <div className="p-8">
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-md bg-(--fill-2) px-3 py-1.5 text-[12px] text-[var(--text-primary)]"
      >
        Reopen error
      </button>
      <ErrorTab
        isOpen={open}
        onClose={() => setOpen(false)}
        message="Example error: the provider returned HTTP 429 (rate limited)."
      />
    </div>
  );
}
