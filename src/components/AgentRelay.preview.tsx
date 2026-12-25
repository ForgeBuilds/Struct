import AgentRelay from "./AgentRelay";

export default function AgentRelayPreview() {
  return (
    <div className="p-8 text-[var(--text-primary)]">
      <AgentRelay
        label="Swarm"
        width={340}
        agents={[
          { id: "scout", name: "Scout", task: "Research", color: "#46bfa6" },
          { id: "f-ai", name: "F-AI", task: "Code", color: "#a689ff" },
          { id: "scribe", name: "Scribe", task: "Docs", color: "#fc995c" },
        ]}
      />
    </div>
  );
}
