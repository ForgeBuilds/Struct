/*
 * Author: madhusudhan
 * Check the LICENSE in the GitHub repo (https://github.com/Lumorix-studios/Struct) for more information on permissions to use this code.
 */

/**
 * Recognise the AI "agent" currently in use (provider + model id) and pick the
 * matching brand mark, so chat messages and the thinking indicator can show the
 * real provider logo instead of a generic icon.
 *
 * This is a local lookup — no network request — so icons render instantly and
 * still work offline. Unknown publishers fall back to an initials tile in
 * `BrandMark`.
 */
import type { BrandKey } from "./brandIcons";
import type { ProviderId } from "./types";

/** Provider defaults, used when the model id does not identify a publisher. */
const PROVIDER_BRANDS: Partial<Record<ProviderId, BrandKey>> = {
  openai: "openai",
  anthropic: "anthropic",
  google: "google",
  nvidia: "nvidia",
  openrouter: "openrouter",
  deepseek: "deepseek",
  mistral: "mistralai",
  xai: "xai",
  perplexity: "perplexity",
  ollama: "ollama",
  llamacpp: "huggingface",
};

/**
 * Model-id substrings → publisher brand. Checked before the provider map so
 * e.g. Groq or OpenRouter serving a Llama model still shows the Meta mark.
 */
const MODEL_BRANDS: Array<[RegExp, BrandKey]> = [
  [/gpt|davinci|o[1-9](?:\b|-|mini)/i, "openai"],
  [/claude/i, "anthropic"],
  [/gemini|gemma|palm/i, "google"],
  [/llama/i, "meta"],
  [/qwen/i, "qwen"],
  [/deepseek/i, "deepseek"],
  [/mistral|mixtral|codestral|magistral|devstral/i, "mistralai"],
  [/grok/i, "xai"],
  [/kimi|moonshot/i, "moonshotai"],
  [/nemotron/i, "nvidia"],
  [/sonar/i, "perplexity"],
  [/huggingface/i, "huggingface"],
];

/** Brand mark for the active provider/model, or `undefined` for generic agents. */
export function brandForAgent(
  provider: ProviderId,
  model: string,
): BrandKey | undefined {
  const id = (model || "").toLowerCase();
  for (const [pattern, brand] of MODEL_BRANDS) {
    if (pattern.test(id)) return brand;
  }
  return PROVIDER_BRANDS[provider];
}
