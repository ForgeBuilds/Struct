import { beforeEach, describe, expect, it } from "vitest";
import { quickContextLimit } from "../src/contextLimits";
import { MODEL_CATALOG } from "../src/modelCatalog";
import type { AISettings } from "../src/types";

const settings = (over: Partial<AISettings> = {}): AISettings => ({
  provider: "openai",
  apiKey: "",
  model: "totally-unknown-model-xyz",
  baseUrl: "https://api.openai.com/v1",
  systemPrompt: "",
  temperature: 0,
  ...over,
});

describe("contextLimits", () => {
  beforeEach(() => localStorage.clear());

  it("falls back to the family heuristic", () => {
    const info = quickContextLimit(settings({ model: "mystery-model" }));
    expect(info.source).toBe("estimate");
    expect(info.limit).toBe(128000);
  });

  it("recognises known families", () => {
    const info = quickContextLimit(settings({ model: "claude-3-7-sonnet" }));
    expect(info.source).toBe("estimate");
    expect(info.limit).toBe(200000);
  });

  it("uses the bundled catalog when a model matches", () => {
    const model = MODEL_CATALOG[0];
    const info = quickContextLimit(settings({ model: model.id }));
    expect(info.source).toBe("catalog");
    expect(info.limit).toBe(model.contextTokens);
  });

  it("prefers the cached provider limit", () => {
    const base = settings({ model: "gpt-4o-mini" });
    localStorage.setItem(
      "neo.context-limits.v1",
      JSON.stringify({
        [`${base.provider}|${base.baseUrl}|${base.model}`]: { limit: 32000, at: Date.now() },
      }),
    );
    const info = quickContextLimit(base);
    expect(info.source).toBe("provider");
    expect(info.limit).toBe(32000);
  });
});
