import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import Markdown from "../src/components/Markdown";

describe("Markdown", () => {
  it("renders headings, links and highlighted code", () => {
    render(
      <Markdown
        content={"# Title\n\nA [link](https://example.com).\n\n```ts\nconst x = 1;\n```"}
      />,
    );
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Title");
    expect(screen.getByRole("link").getAttribute("href")).toBe("https://example.com");
    expect(document.querySelector("pre code")).toBeTruthy();
  });

  it("renders tables and lists", () => {
    render(<Markdown content={"- one\n- two\n\n| a | b |\n| - | - |\n| 1 | 2 |"} />);
    expect(document.querySelectorAll("li")).toHaveLength(2);
    expect(document.querySelector("table")).toBeTruthy();
  });
});
