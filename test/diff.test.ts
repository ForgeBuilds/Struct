import { describe, expect, it } from "vitest";
import { computeLineDiff } from "../src/diff";

describe("computeLineDiff", () => {
  it("classifies added and removed lines", () => {
    const lines = computeLineDiff("a\nb", "a\nc");
    expect(lines.some((line) => line.type === "add")).toBe(true);
    expect(lines.some((line) => line.type === "del")).toBe(true);
  });

  it("returns only context for identical text", () => {
    const lines = computeLineDiff("same\ntext", "same\ntext");
    expect(lines.every((line) => line.type === "ctx")).toBe(true);
  });
});
