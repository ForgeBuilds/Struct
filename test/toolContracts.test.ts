import { describe, expect, it } from "vitest";
import {
  ANTHROPIC_TOOLS,
  GEMINI_FUNCTION_DECLARATIONS,
  OPENAI_TOOLS,
  TOOL_DESCRIPTIONS,
  TOOL_JSON_SCHEMAS,
  TOOL_LABELS,
  isToolName,
  toolCategory,
  type ToolName,
} from "../src/agentic";

const names = Object.keys(TOOL_JSON_SCHEMAS) as ToolName[];
const CATEGORIES = new Set([
  "files-read",
  "files-write",
  "shell",
  "network",
  "desktop",
  "swarm",
  "media",
  "integrations",
  "mcp",
  "other",
]);

describe("tool contracts", () => {
  it("registers a meaningful number of tools", () => {
    expect(names.length).toBeGreaterThan(20);
  });

  it("exposes the same tools for every provider protocol", () => {
    expect(OPENAI_TOOLS).toHaveLength(names.length);
    expect(ANTHROPIC_TOOLS).toHaveLength(names.length);
    expect(GEMINI_FUNCTION_DECLARATIONS).toHaveLength(names.length);
    for (const tool of OPENAI_TOOLS) expect(names).toContain(tool.function.name);
    for (const tool of ANTHROPIC_TOOLS) expect(names).toContain(tool.name);
    for (const tool of GEMINI_FUNCTION_DECLARATIONS) expect(names).toContain(tool.name);
  });

  for (const name of names) {
    it(`${name} is fully registered`, () => {
      expect(isToolName(name)).toBe(true);
      expect(TOOL_LABELS[name]?.length ?? 0).toBeGreaterThan(0);
      expect(TOOL_DESCRIPTIONS[name]?.length ?? 0).toBeGreaterThan(0);
      const schema = TOOL_JSON_SCHEMAS[name];
      expect(schema.description.length).toBeGreaterThan(10);
      expect(schema.parameters.type).toBe("object");
      expect(CATEGORIES.has(toolCategory(name))).toBe(true);
    });
  }
});
