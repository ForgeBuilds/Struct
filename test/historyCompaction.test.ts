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

  it("keeps leading system messages and digests the dropped span", () => {
    const history: Message[] = [
      message("system", "you are a careful agent"),
      message("user", "the original task"),
    ];
    for (let index = 0; index < 20; index += 1) {
      history.push(
        message("assistant", "calling", {
          toolCalls: [{ id: `c${index}`, name: "read_file", arguments: { path: "a.ts" } }],
        }),
      );
      history.push(message("tool", "y".repeat(2000), { toolCallId: `c${index}`, toolName: "read_file" }));
    }
    const result = compactHistory(history, 4000);
    expect(result.compacted).toBe(true);
    expect(result.history[0].role).toBe("system");
    expect(result.history[1].content).toBe("the original task");
    const marker = result.history[2].content;
    expect(marker).toContain("Earlier context compacted");
    expect(marker).toContain("read_file");
  });

  it("honours compaction options", () => {
    const history: Message[] = [message("user", "go")];
    for (let index = 0; index < 10; index += 1) {
      history.push(message("assistant", "x".repeat(4000)));
    }
    expect(compactHistory(history, 200_000, { trigger: 0.99 }).compacted).toBe(false);
    expect(compactHistory(history, 2000, { trigger: 0.1, target: 0.05 }).compacted).toBe(true);
  });

  it("trims old tool output and screenshots in tiers", () => {
    const history: Message[] = [];
    for (let index = 0; index < 8; index += 1) {
      history.push(
        message("assistant", "call", {
          toolCalls: [{ id: `c${index}`, name: "run_command", arguments: {} }],
        }),
      );
      history.push(message("tool", `${index}${"y".repeat(3999)}`, { toolCallId: `c${index}` }));
    }
    history.push(message("user", "latest", { images: ["data:image/png;base64,a"] }));
    const next = conserveAgentHistory(history);
    const tools = next.filter((entry) => entry.role === "tool");
    // Oldest three are cut to the smallest tier…
    expect(tools.slice(0, 3).every((entry) => (entry.content?.length ?? 0) <= 250)).toBe(true);
    // …the next three to the middle tier…
    expect(tools.slice(3, 6).every((entry) => (entry.content?.length ?? 0) <= 900)).toBe(true);
    // …and the newest two are untouched.
    expect(tools.slice(6).every((entry) => (entry.content?.length ?? 0) === 4000)).toBe(true);
  });

  it("stubs duplicate tool output, keeping the newest copy", () => {
    const repeated = "z".repeat(1000);
    const history: Message[] = [
      message("tool", repeated, { toolCallId: "old" }),
      message("assistant", "again"),
      message("tool", repeated, { toolCallId: "new" }),
    ];
    const next = conserveAgentHistory(history);
    expect(next[0].content).toContain("duplicate tool output omitted");
    expect(next[2].content).toBe(repeated);
  });

  it("drops all but the newest screenshot", () => {
    const history: Message[] = [
      message("tool", "shot 1", { images: ["data:image/png;base64,1"] }),
      message("tool", "shot 2", { images: ["data:image/png;base64,2"] }),
      message("tool", "shot 3", { images: ["data:image/png;base64,3"] }),
    ];
    const next = conserveAgentHistory(history);
    expect(next.filter((entry) => entry.images?.length).length).toBe(1);
    expect(next[2].images).toEqual(["data:image/png;base64,3"]);
    expect(next[0].content).toContain("older image omitted");
  });

  it("trims old assistant replies and old user context but not the first request", () => {
    const history: Message[] = [
      message("user", "opening", { context: "c".repeat(2000) }),
      message("assistant", "a".repeat(1000)),
      message("user", "second", { context: "c".repeat(2000) }),
      message("assistant", "b".repeat(1000)),
      message("user", "third", { context: "c".repeat(2000) }),
    ];
    const next = conserveAgentHistory(history, { keepAssistantReplies: 1, keepUserContexts: 1 });
    // First user message keeps its full context…
    expect(next[0].context?.length).toBe(2000);
    // …older-than-newest user context is trimmed.
    expect(next[2].context?.length ?? 0).toBeLessThan(400);
    // The newest assistant reply is kept, the older one trimmed.
    expect(next[1].content.length).toBeLessThan(400);
    expect(next[3].content.length).toBe(1000);
  });

  it("returns the same reference when nothing needs trimming", () => {
    const history = [message("user", "hi"), message("assistant", "hello")];
    expect(conserveAgentHistory(history)).toBe(history);
  });

  it("honours conserve options", () => {
    const history: Message[] = [
      message("tool", "x".repeat(500)),
      message("tool", "x".repeat(500)),
    ];
    const next = conserveAgentHistory(history, {
      keepToolOutputs: 0,
      midToolOutputs: 0,
      oldToolChars: 50,
    });
    expect(next.every((entry) => (entry.content?.length ?? 0) < 200)).toBe(true);
  });
});
