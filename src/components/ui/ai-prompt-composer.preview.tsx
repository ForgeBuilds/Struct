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
        onSend={() => undefined}
        onStop={() => undefined}
      />
    </div>
  );
}
