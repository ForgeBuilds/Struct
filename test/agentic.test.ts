import { describe, expect, it } from "vitest";
import { parseToolCalls, stripToolCalls } from "../src/agentic";

describe("tool-call parsing", () => {
  it("parses JSON tool_call blocks", () => {
    const calls = parseToolCalls('<tool_call>{"name":"read_file","arguments":{"path":"a.ts"}}</tool_call>');
    expect(calls).toHaveLength(1);
    expect(calls[0].name).toBe("read_file");
    expect(calls[0].arguments.path).toBe("a.ts");
  });

  it("strips markup from displayed text", () => {
    expect(stripToolCalls('hi <tool_call>{"name":"x"}</tool_call>')).toBe("hi");
  });
});
