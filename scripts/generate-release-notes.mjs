/*
 * Author: F-AI
 * Check the LICENSE in the GitHub repo (https://github.com/f-ai-labs/Struct) for more information on permissions to use this code.
 */


import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";

const root = process.cwd();
const packageJson = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const version = process.argv[2] ?? packageJson.version;
const output = process.argv[3] ?? `RELEASE_NOTES_v${version}.md`;

function git(...args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
}

function findPreviousTag() {
  const current = version.split(".").map(Number);
  const tags = git("tag", "--list", "Release_v*")
    .split(/\r?\n/)
    .filter(Boolean)
    .map((tag) => {
      const match = tag.match(/^Release_v_?(\d+)\.(\d+)\.(\d+)/);
      return match
        ? { tag, version: [Number(match[1]), Number(match[2]), Number(match[3])] }
        : null;
    })
    .filter(Boolean)
    .filter(({ version: candidate }) =>
      candidate.some((part, index) => part !== current[index] && part < current[index])
    )
    .sort((a, b) => {
      for (let i = 0; i < 3; i++) {
        if (a.version[i] !== b.version[i]) return b.version[i] - a.version[i];
      }
      return 0;
    });
  return tags[0]?.tag ?? "";
}

function classify(subject) {
  const text = subject.toLowerCase();
  if (/(fix|debug|bug|error|crash|repair|resolve|security|403|oauth)/.test(text)) return "Fixes";
  if (/(add|addition|feature|support|implement|introduc|mcp|agent|ollama)/.test(text)) return "Added";
  if (/(ui|ux|theme|style|layout|icon|design|refactor|rework|improv)/.test(text)) return "Improvements";
  if (/(readme|doc|license|release)/.test(text)) return "Documentation & maintenance";
  return "Other changes";
}

const previousTag = findPreviousTag();
const range = previousTag ? `${previousTag}..HEAD` : "HEAD";
const commits = git("log", "--no-merges", "--format=%h%x09%s", range)
  .split(/\r?\n/)
  .filter(Boolean)
  .map((line) => {
    const [sha, ...subjectParts] = line.split("\t");
    const subject = subjectParts.join("\t");
    return { sha, subject, category: classify(subject) };
  });

const diffBase = previousTag || "HEAD";
const stats = git("diff", "--stat", "--summary", diffBase)
  .split(/\r?\n/)
  .filter(Boolean)
  .filter((line) => !line.includes(output));
const changedFiles = git("diff", "--name-only", diffBase)
  .split(/\r?\n/)
  .filter(Boolean)
  .filter((file) => file !== output);
const workingFiles = git("status", "--porcelain")
  .split(/\r?\n/)
  .filter(Boolean)
  .map((line) => {
    // git() trims its output, which eats the leading space of the first " M" line,
    // so the status code is matched instead of sliced at a fixed offset.
    const [, status = "??", file = line] = line.match(/^(.{1,2})\s+(.*)$/) ?? [];
    return { status: status.trim() || "??", file: file.replace(/^"(.*)"$/, "$1") };
  })
  .filter(({ file }) => file !== output);
const workingStats = git("diff", "--stat", "HEAD")
  .split(/\r?\n/)
  .filter(Boolean)
  .filter((line) => !line.includes(output));
const categories = ["Added", "Improvements", "Fixes", "Documentation & maintenance", "Other changes"];
const lines = [
  `# Neo v${version} — Release Notes`,
  "",
  `**Release:** v${version}`,
  `**Range:** \`${range}\` (${commits.length} commits)`,
  `**Generated:** ${new Date().toISOString()}`,
  "",
  "This file is generated from Git history and changed-file metadata. Run `npm run release:notes -- <version>` to regenerate it.",
  "",
];

for (const category of categories) {
  const items = commits.filter((commit) => commit.category === category);
  if (items.length === 0) continue;
  lines.push(`## ${category}`, "");
  for (const item of items) lines.push(`- ${item.subject} (\`${item.sha}\`)`);
  lines.push("");
}

lines.push("## Changed files", "");
if (changedFiles.length === 0) {
  lines.push("- No committed file changes found in the selected range.", "");
} else {
  for (const file of changedFiles) lines.push(`- \`${file}\``);
  lines.push("");
}

lines.push("## Diff summary", "");
if (stats.length === 0) lines.push("- No diff statistics available.", "");
else lines.push("```text", ...stats, "```", "");

if (workingFiles.length > 0) {
  lines.push("## Uncommitted changes in this build", "");
  lines.push(
    "These files are edited in the working tree, so they are part of the bundled",
    "binaries even though they are outside the commit range above. Commit them",
    "before tagging the release so the tag matches the shipped build:",
    "",
  );
  for (const item of workingFiles) lines.push(`- \`${item.status}\` \`${item.file}\``);
  lines.push("");
  if (workingStats.length > 0) {
    lines.push("Tracked working-tree diff:", "", "```text", ...workingStats, "```", "");
  }
}

writeFileSync(join(root, output), `${lines.join("\n")}\n`, "utf8");
console.log(`Wrote ${output} from ${range}.`);
