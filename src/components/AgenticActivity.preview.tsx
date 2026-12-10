import { useState } from "react";
import "../editor.css";
import AgenticActivity from "./AgenticActivity";
import type { AgenticActivity as AgenticActivityType } from "../agentic";

const DONE_ITEMS: AgenticActivityType[] = [
  {
    id: "a1",
    tool: "read_file",
    args: { path: "src/middleware/auth.ts" },
    status: "done",
    durationMs: 120,
    output:
      "export function authMiddleware(req: Request, res: Response, next: NextFunction) {\n  const header = req.headers.authorization;\n  if (!header?.startsWith(\"Bearer \")) {\n    return res.status(401).json({ error: \"missing bearer token\" });\n  }\n  return next();\n}",
  },
  {
    id: "a2",
    tool: "read_file",
    args: { path: "src/middleware/auth.d.ts" },
    status: "done",
    durationMs: 86,
    output: "export interface SessionClaims {\n  sub: string;\n  role: Role;\n}",
  },
  {
    id: "a3",
    tool: "write_file",
    args: { path: "src/middleware/verify-options.ts" },
    status: "done",
    durationMs: 240,
    output: "Wrote src/middleware/verify-options.ts (612 chars).",
    diff: [
      { type: "add", text: "export const ALLOWED_ALGORITHMS = [\"HS256\"] as const;" },
      { type: "del", text: "export const verifyOptions = { algorithms: undefined };" },
      { type: "ctx", text: "export type VerifyOptions = { algorithms: readonly string[] };" },
    ],
  },
  {
    id: "a4",
    tool: "run_command",
    args: { command: "npm test" },
    status: "error",
    durationMs: 1500,
    error: "2 tests failed: auth.test.ts expected 401, received 200",
  },
];

const RUNNING_ITEMS: AgenticActivityType[] = [
  DONE_ITEMS[0],
  {
    id: "b2",
    tool: "search_files",
    args: { path: "src", pattern: "jwt.verify" },
    status: "running",
  },
];

export default function AgenticActivityPreview() {
  const [mode, setMode] = useState<"done" | "running" | "pending">("done");
  const items = mode === "running" ? RUNNING_ITEMS : mode === "pending" ? [] : DONE_ITEMS;
  const pending: AgenticActivityType | null =
    mode === "pending"
      ? { id: "p1", tool: "run_command", args: { command: "npm run build" }, status: "pending" }
      : null;

  return (
    <div className="mx-auto w-full max-w-3xl px-6 py-10 text-[var(--text-primary)]">
      <div className="mb-6 flex gap-2">
        {(["done", "running", "pending"] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setMode(m)}
            className={`rounded-full border px-3 py-1 text-[12px] font-medium ${
              mode === m
                ? "border-[var(--text-primary)] bg-[var(--text-primary)] text-[var(--bg-base)]"
                : "border-(--border) text-[var(--text-muted)]"
            }`}
          >
            {m}
          </button>
        ))}
      </div>
      <div className="flex justify-end">
        <div className="max-w-[80%] rounded-2xl bg-(--fill-2) px-4 py-2.5 text-[14px] leading-relaxed shadow-xs">
          Audit our auth middleware for security vulnerabilities and add regression tests.
        </div>
      </div>
      <AgenticActivity
        items={items}
        pending={pending}
        onApprove={(id) => console.log("approve", id)}
        onDeny={(id) => console.log("deny", id)}
      />
    </div>
  );
}
