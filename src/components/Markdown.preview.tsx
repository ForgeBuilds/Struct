import Markdown from "./Markdown";

const SAMPLE = `# Struct Markdown

A paragraph with **bold**, _italic_, \`inline code\` and a [link](https://example.com).

## Lists

- first item
- second item with \`code\`

1. ordered
2. items

> A blockquote that should read comfortably.

\`\`\`ts
// highlighted code block
const answer = 42;
function greet(name: string) {
  return \`hello \${name}\`;
}
\`\`\`

| Tool | Status |
| --- | --- |
| read_file | ok |
| run_command | error |

---

Final paragraph.`;

export default function MarkdownPreview() {
  return (
    <div className="mx-auto max-w-3xl p-6 text-[var(--text-primary)]">
      <Markdown content={SAMPLE} />
    </div>
  );
}
