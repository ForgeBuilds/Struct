import { describe, expect, it } from "vitest";
import {
  compactHistory,
  conserveAgentHistory,
  estimateHistoryTokens,
} from "../src/historyCompaction";
import type { Message } from "../src/types";

const message = (
  role: Message["role"],
  content: string,
  extra: Partial<Message> = {},
): Message => ({ role, content, ...extra });

describe("historyCompaction", () => {
  it("leaves short histories untouched", () => {
    const history = [message("user", "hi"), message("assistant", "hello")];
    expect(estimateHistoryTokens(history)).toBeLessThan(100);
    const result = compactHistory(history, 10_000);
    expect(result.compacted).toBe(false);
    expect(result.history).toBe(history);
  });

  it("keeps the first request and the newest turns when compacting", () => {
    const history: Message[] = [message("user", "original request")];
    for (let index = 0; index < 40; index += 1) {
      history.push(message(index % 2 ? "assistant" : "user", "x".repeat(2000)));
    }
    const before = estimateHistoryTokens(history);
    const result = compactHistory(history, 4000);
    expect(result.compacted).toBe(true);
    expect(result.dropped).toBeGreaterThan(0);
    expect(result.history[0].content).toBe("original request");
    expect(result.history[1].content).toContain("Earlier context compacted");
    expect(estimateHistoryTokens(result.history)).toBeLessThan(before);
  });

  it("keeps every retained tool result next to its assistant call", () => {
    const history: Message[] = [message("user", "go")];
    for (let index = 0; index < 20; index += 1) {
      history.push(
        message("assistant", "running", {
          toolCalls: [{ id: `c${index}`, name: "get_time", arguments: {} }],
        }),
      );
      history.push(message("tool", "output ".repeat(20), { toolCallId: `c${index}` }));
    }
    const result = compactHistory(history, 800);
    expect(result.compacted).toBe(true);
    const keptToolIds = new Set(
      result.history.filter((entry) => entry.role === "tool").map((entry) => entry.toolCallId),
    );
    const callIds = new Set(
      result.history.flatMap((entry) => entry.toolCalls?.map((call) => call.id) ?? []),
    );
    for (const id of keptToolIds) expect(callIds.has(id)).toBe(true);
  });

  it("trims old tool output and screenshots", () => {
    const history: Message[] = [];
    for (let index = 0; index < 8; index += 1) {
      history.push(
        message("assistant", "call", {
          toolCalls: [{ id: `c${index}`, name: "run_command", arguments: {} }],
        }),
      );
      history.push(message("tool", "y".repeat(4000), { toolCallId: `c${index}` }));
    }
    history.push(message("user", "latest", { images: ["data:image/png;base64,a"] }));
    const next = conserveAgentHistory(history);
    const tools = next.filter((entry) => entry.role === "tool");
    expect(tools.slice(0, 4).every((entry) => (entry.content?.length ?? 0) <= 700)).toBe(true);
    expect(tools.slice(4).every((entry) => (entry.content?.length ?? 0) > 1000)).toBe(true);
  });
});
