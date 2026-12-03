import { useEffect, useEffectEvent, useState } from "react";
import { IoCheckmark } from "react-icons/io5";

/** One selectable answer the agent offered. */
export interface QnaOption {
  label: string;
  /** Optional one-line explanation shown under the label. */
  description?: string;
}

/** A question the agent is waiting on. Mirrors the `ask_user` tool input. */
export interface QnaQuestion {
  id: string;
  /** Short category chip, e.g. "Database". */
  header?: string;
  question: string;
  options?: QnaOption[];
  /** Allow selecting more than one option. */
  multiple?: boolean;
  /** Show a free-text field in addition to (or instead of) the options. */
  allowOther?: boolean;
}

/** What the user picked. */
export interface QnaAnswer {
  /** Chosen option labels, in click order. */
  selected: string[];
  /** Free-text answer, when the user typed their own. */
  other?: string;
}

interface QnaProps {
  question: QnaQuestion;
  /** Called once with the user's answer. */
  onSubmit: (answer: QnaAnswer) => void;
  /** Called when the user dismisses the question without answering. */
  onCancel: () => void;
}

/**
 * Modal that renders an agent's clarifying question: a header chip, the
 * question, and either option buttons or a free-text field (or both).
 *
 * Keyboard: 1–9 toggle an option, Enter submits, Escape cancels.
 */
export default function QNA({ question, onSubmit, onCancel }: QnaProps) {
  const options = question.options ?? [];
  const allowOther = (question.allowOther ?? true) || options.length === 0;
  const multiple = question.multiple ?? false;

  const [selected, setSelected] = useState<string[]>([]);
  const [other, setOther] = useState("");
  const canSubmit = selected.length > 0 || other.trim().length > 0;

  const toggle = (label: string) => {
    if (!multiple) setOther(""); // a single choice replaces a typed answer
    setSelected((prev) => {
      if (multiple) {
        return prev.includes(label)
          ? prev.filter((item) => item !== label)
          : [...prev, label];
      }
      // Single choice: clicking the active option clears it, otherwise replace.
      return prev[0] === label ? [] : [label];
    });
  };

  const submit = () => {
    if (!canSubmit) return;
    const answer: QnaAnswer = { selected };
    const trimmed = other.trim();
    if (trimmed) answer.other = trimmed;
    onSubmit(answer);
  };

  // Keyboard: Escape skips, Enter submits, 1–9 toggle an option. An effect
  // event keeps the listener bound once while always seeing fresh state.
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      onCancel();
      return;
    }
    if (event.key === "Enter" && !(event.target instanceof HTMLTextAreaElement)) {
      event.preventDefault();
      submit();
      return;
    }
    // Number shortcuts, but only when the user is not typing.
    if (
      event.target instanceof HTMLInputElement ||
      event.target instanceof HTMLTextAreaElement
    ) {
      return;
    }
    const index = Number(event.key) - 1;
    if (Number.isInteger(index) && index >= 0 && index < options.length) {
      event.preventDefault();
      toggle(options[index].label);
    }
  });

  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div
      className="dialog-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-6"
      onClick={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="qna-title"
        className="panel-in w-full max-w-lg overflow-hidden rounded-xl  bg-[var(--bg-elevated)] shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center gap-2 px-5 pt-4">
          
          {question.header && (
            <span className="rounded-full bg-[var(--fill-0)] px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
              {question.header}
            </span>
          )}
        </div>

        {/* Question */}
        <p
          id="qna-title"
          className="m-0 px-5 pt-2 text-[13.5px] font-medium leading-6 text-[var(--text-primary)]"
        >
          {question.question}
        </p>

        {/* Options */}
        {(options.length > 0 || allowOther) && (
          <div className="mt-3 space-y-1.5 px-5">
            {options.map((option, index) => {
              const active = selected.includes(option.label);
              return (
                <button
                  key={option.label}
                  type="button"
                  onClick={() => toggle(option.label)}
                  aria-pressed={active}
                  className={`flex w-full items-start gap-3 rounded-lg px-3 py-2 text-left transition ${
                    active
                      ? "border-[var(--accent)] bg-[var(--accent)]/10"
                      : "border-[var(--border)] hover:border-[var(--border-strong)] hover:bg-[var(--fill-1)]"
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center border text-[10px] ${
                      multiple ? "rounded" : "rounded-full"
                    } ${
                      active
                        ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                        : "border-[var(--border-strong)] text-transparent"
                    }`}
                  >
                    {active ? <IoCheckmark size={11} /> : index + 1}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[12.5px] font-medium text-[var(--text-primary)]">
                      {option.label}
                    </span>
                    {option.description && (
                      <span className="mt-0.5 block text-[11.5px] leading-4 text-[var(--text-muted)]">
                        {option.description}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}

            {allowOther && (
              <label
                className={`flex items-center gap-3 rounded-lg border px-3 py-2 transition ${
                  other.trim()
                    ? "border-[var(--accent)] bg-[var(--accent)]/10"
                    : "border-[var(--border)] focus-within:border-[var(--border-strong)]"
                }`}
              >
                <span
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border text-[10px] ${
                    other.trim()
                      ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                      : "border-[var(--border-strong)] text-transparent"
                  }`}
                >
                  <IoCheckmark size={11} />
                </span>
                <input
                  value={other}
                  onChange={(event) => {
                    setOther(event.target.value);
                    // A typed answer replaces a single choice.
                    if (!multiple) setSelected([]);
                  }}
                  placeholder="Type your own answer…"
                  aria-label="Your answer"
                  className="w-full bg-transparent text-[12.5px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-faint)]"
                />
              </label>
            )}
          </div>
        )}

        {/* Footer */}
        <div className="mt-4 flex items-center justify-end gap-2 border-t border-[var(--border)] px-5 py-3">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md px-3 py-1.5 text-[12px] font-medium text-[var(--text-muted)] transition hover:text-[var(--text-primary)]"
          >
            Skip
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={!canSubmit}
            className="rounded-md bg-[var(--accent)] px-3.5 py-1.5 text-[12px] font-semibold text-[var(--on-accent)] transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Submit
          </button>
        </div>
      </div>
    </div>
  );
}
