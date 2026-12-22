import AIComposer from "./ai-prompt-composer";

export default function AIComposerPreview() {
  return (
    <div className="mx-auto max-w-2xl p-6 text-[var(--text-primary)]">
      <AIComposer
        placeholder="Message Struct…"
        models={[
          { key: "openai:gpt-4o-mini", name: "gpt-4o-mini", tag: "OpenAI" },
          { key: "ollama:llama3.2", name: "llama3.2", tag: "Ollama" },
        ]}
        defaultModel="openai:gpt-4o-mini"
        defaultEffort="Medium"
        slashCommands={[
          { name: "summarize", description: "Summarize the conversation" },
          { name: "explain", description: "Explain the last answer" },
        ]}
        onMentionSearch={async (query) =>
          ["src/App.tsx", "src/agentic.ts", "src/store.ts"]
            .filter((path) => path.toLowerCase().includes(query.toLowerCase()))
            .map((path) => ({ label: path, insert: `${path} ` }))
        }
        onSend={() => undefined}
        onStop={() => undefined}
      />
    </div>
  );
}
