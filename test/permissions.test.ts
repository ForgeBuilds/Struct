import { describe, expect, it } from "vitest";
import { isDestructive, toolCategory } from "../src/agentic";

describe("tool permissions", () => {
  it("groups tools by category", () => {
    expect(toolCategory("read_file")).toBe("files-read");
    expect(toolCategory("write_file")).toBe("files-write");
    expect(toolCategory("run_command")).toBe("shell");
    expect(toolCategory("web_search")).toBe("network");
    expect(toolCategory("computer_click")).toBe("desktop");
    expect(toolCategory("spawn_agents")).toBe("swarm");
    expect(toolCategory("gmail_send")).toBe("integrations");
    expect(toolCategory("mcp_foo_bar")).toBe("mcp");
    expect(toolCategory("ask_user")).toBe("other");
  });

  it("marks mutating tools as destructive", () => {
    expect(isDestructive("write_file")).toBe(true);
    expect(isDestructive("read_file")).toBe(false);
  });
});
