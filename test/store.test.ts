import { beforeEach, describe, expect, it } from "vitest";
import { loadSessionById, saveSessions } from "../src/store";
import type { ChatSession } from "../src/types";

const session = (id: string, over: Partial<ChatSession> = {}): ChatSession => ({
  id,
  title: id,
  messages: [{ role: "user", content: `${id}-message` }],
  createdAt: 1,
  updatedAt: 1,
  ...over,
});

describe("session persistence", () => {
  beforeEach(() => localStorage.clear());

  it("keeps disk messages for unloaded sessions", async () => {
    await saveSessions([session("a"), session("b")]);
    await saveSessions([
      session("a", { messages: [], messagesLoaded: false, messageCount: 1, updatedAt: 2 }),
    ]);
    const reloaded = await loadSessionById("a");
    expect(reloaded?.messages).toHaveLength(1);
  });

  it("removes deleted sessions from disk", async () => {
    await saveSessions([session("a"), session("b")]);
    await saveSessions([session("a")]);
    expect(await loadSessionById("b")).toBeNull();
  });
});
