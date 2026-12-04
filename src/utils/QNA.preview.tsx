//test version of the QNA modal the agent can use
//edit this freely it has no effects on the production build
import { useState } from "react";
import QNA, { type QnaAnswer, type QnaQuestion } from "./QNA";

const SINGLE: QnaQuestion = {
  id: "preview-single",
  header: "Database",
  question:
    "Which database should the new service use? This affects migrations and local setup.",
  options: [
    { label: "Postgres", description: "Relational, needs a running server." },
    { label: "SQLite", description: "File-based, zero setup, great for local dev." },
    { label: "MongoDB", description: "Document store, flexible schema." },
  ],
  allowOther: true,
};

const MULTIPLE: QnaQuestion = {
  id: "preview-multiple",
  header: "Scope",
  question: "Which platforms should this release target?",
  multiple: true,
  options: [
    { label: "Linux" },
    { label: "macOS" },
    { label: "Windows" },
  ],
};

const FREE_TEXT: QnaQuestion = {
  id: "preview-free",
  header: "Name",
  question: "What should the new project folder be called?",
};

export default function QnaPreview() {
  const [question, setQuestion] = useState<QnaQuestion | null>(SINGLE);
  const [answer, setAnswer] = useState<QnaAnswer | null>(null);

  const open = (next: QnaQuestion) => {
    setAnswer(null);
    setQuestion({ ...next, id: `${next.id}-${Date.now()}` });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => open(SINGLE)}
          className="rounded-md bg-[var(--accent)] px-3 py-1.5 text-[12px] font-medium text-[var(--on-accent)] hover:opacity-90"
        >
          Single choice
        </button>
        <button
          type="button"
          onClick={() => open(MULTIPLE)}
          className="rounded-md border border-[var(--border)] px-3 py-1.5 text-[12px] text-[var(--text-primary)] hover:bg-[var(--fill-2)]"
        >
          Multi choice
        </button>
        <button
          type="button"
          onClick={() => open(FREE_TEXT)}
          className="rounded-md border border-[var(--border)] px-3 py-1.5 text-[12px] text-[var(--text-primary)] hover:bg-[var(--fill-2)]"
        >
          Free text
        </button>
      </div>

      <pre className="overflow-auto rounded-lg border border-[var(--border)] bg-[var(--fill-1)] p-3 font-mono text-[11px] leading-5 text-[var(--text-secondary)]">
        {answer ? JSON.stringify(answer, null, 2) : "// answer will appear here"}
      </pre>

      {question && (
        <QNA
          key={question.id}
          question={question}
          onSubmit={(value) => {
            setAnswer(value);
            setQuestion(null);
          }}
          onCancel={() => {
            setAnswer(null);
            setQuestion(null);
          }}
        />
      )}
    </div>
  );
}
