import { describe, expect, it } from "vitest";
import { shortPath } from "../src/utils";

describe("shortPath", () => {
  it("handles empty values", () => {
    expect(shortPath(null)).toBe("");
  });

  it("keeps short paths intact", () => {
    expect(shortPath("a.ts")).toBe("a.ts");
    expect(shortPath("/one/two.ts")).toBe("/one/two.ts");
  });

  it("keeps the last three segments of long paths", () => {
    expect(shortPath("/a/b/c/d/e.ts")).toBe(".../c/d/e.ts");
    expect(shortPath("C:\\Users\\me\\project\\deep\\file.tsx")).toBe(".../project/deep/file.tsx");
  });
});
