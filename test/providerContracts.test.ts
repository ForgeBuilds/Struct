import { describe, expect, it } from "vitest";
import {
  PROVIDERS,
  PROVIDER_OPTIONS,
  getProviderSpec,
  providerById,
} from "../src/providers";
import { DEFAULT_SETTINGS } from "../src/types";

describe("provider contracts", () => {
  it("lists every provider exactly once", () => {
    expect(PROVIDER_OPTIONS).toHaveLength(Object.keys(PROVIDERS).length);
    expect(new Set(PROVIDER_OPTIONS.map((option) => option.id)).size).toBe(
      PROVIDER_OPTIONS.length,
    );
  });

  for (const option of PROVIDER_OPTIONS) {
    describe(option.id, () => {
      const base = providerById(option.id);
      const settings = {
        ...DEFAULT_SETTINGS,
        provider: option.id,
        baseUrl: base.defaultBaseUrl || "https://example.com/v1",
        model: base.defaultModel || "test-model",
        apiKey: "test-key",
      };

      it("resolves its own spec", () => {
        expect(providerById(option.id).id).toBe(option.id);
        expect(getProviderSpec(settings).id).toBe(option.id);
        expect(getProviderSpec(settings).label.length).toBeGreaterThan(0);
      });

      it("builds a request without throwing", () => {
        const spec = getProviderSpec(settings);
        expect(spec.buildUrl(settings)).toMatch(/^https?:\/\//);
        const body = spec.buildBody(settings, [{ role: "user", content: "hi" }], {
          maxOutputTokens: 32,
          enableTools: false,
        });
        expect(body).toBeTypeOf("object");
      });

      it("survives empty stream chunks", () => {
        const spec = getProviderSpec(settings);
        expect(spec.extractDelta({})).toBeNull();
        expect((spec.extractContent({}) ?? "").trim()).toBe("");
      });
    });
  }
});
