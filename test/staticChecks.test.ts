import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const list = (dir: string, pattern: RegExp) =>
  readdirSync(join(root, dir)).filter((name) => pattern.test(name));

describe("static checks", () => {
  for (const file of list("electron", /\.cjs$/)) {
    it(`electron/${file} parses`, () => {
      execFileSync(process.execPath, ["--check", join(root, "electron", file)], {
        stdio: "pipe",
      });
    });
  }

  for (const file of list("electron", /\.py$/)) {
    it(`electron/${file} compiles`, () => {
      const path = join(root, "electron", file);
      execFileSync(
        "python3",
        ["-c", `compile(open(r"${path}").read(), r"${path}", "exec")`],
        { stdio: "pipe" },
      );
    });
  }

  for (const file of list("scripts", /\.mjs$/)) {
    it(`scripts/${file} parses`, () => {
      execFileSync(process.execPath, ["--check", join(root, "scripts", file)], {
        stdio: "pipe",
      });
    });
  }

  it("locale files are valid JSON", () => {
    for (const file of list("src/locales", /\.json$/)) {
      expect(() =>
        JSON.parse(readFileSync(join(root, "src/locales", file), "utf8")),
      ).not.toThrow();
    }
  });
});
