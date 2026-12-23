/*
 * Speech-to-text helpers for the composer's microphone.
 *
 * All transcription goes through an OpenAI-compatible
 * `POST {baseUrl}/audio/transcriptions` endpoint. That keeps the renderer
 * simple (record → WAV → native fetch) and works with the providers Struct
 * already supports. Local-only providers (Ollama / llama.cpp) do not expose
 * speech endpoints, so they simply don't get a transcription target here.
 */
import { buildAuthHeaders, getProviderSpec } from "./providers";
import type { AISettings, ProviderId } from "./types";

export interface TranscriptionTarget {
  /** Full `/audio/transcriptions` endpoint. */
  endpoint: string;
  /** Transcription model id understood by this provider. */
  model: string;
  /** Auth + static headers for the request. */
  headers: Record<string, string>;
}

/**
 * Providers with an OpenAI-compatible speech-to-text endpoint and the model
 * id each one expects. Kept intentionally explicit: sending a Whisper model
 * id to a provider that does not have it just produces a 400.
 */
const TRANSCRIPTION_MODELS: Partial<Record<ProviderId, string>> = {
  openai: "whisper-1",
  groq: "whisper-large-v3-turbo",
  mistral: "voxtral-mini-latest",
  deepinfra: "openai/whisper-large-v3",
  together: "openai/whisper-large-v3",
  fireworks: "whisper-v3",
  sambanova: "Whisper-Large-v3",
  freellmapi: "auto",
  custom: "whisper-1",
};

/** True when the provider can transcribe audio. */
export function supportsTranscription(provider: ProviderId): boolean {
  return Boolean(TRANSCRIPTION_MODELS[provider]);
}

/** Build the native transcription request, or `null` when unsupported. */
export function transcriptionTarget(settings: AISettings): TranscriptionTarget | null {
  const model = TRANSCRIPTION_MODELS[settings.provider];
  if (!model) return null;

  const spec = getProviderSpec(settings);
  const baseUrl = (settings.baseUrl || spec.defaultBaseUrl)
    .trim()
    .replace(/\/+$/, "")
    // A pasted chat endpoint should still yield the transcription path.
    .replace(/\/(chat\/completions|responses)$/i, "");
  if (!baseUrl) return null;

  return {
    endpoint: `${baseUrl}/audio/transcriptions`,
    model,
    headers: buildAuthHeaders(spec, settings.apiKey),
  };
}

/** Best-effort language hint (Whisper accepts ISO-639-1 codes). An explicit
 *  override (Settings → Chat & Composer → Dictation language) wins over the
 *  system locale. */
export function speechLanguage(override?: string | null): string | undefined {
  // Accept region tags (pt-BR) by keeping the primary subtag.
  const chosen = (override ?? "").trim().toLowerCase().split("-")[0];
  if (/^[a-z]{2}$/.test(chosen)) return chosen;
  if (typeof navigator === "undefined") return undefined;
  const tag = navigator.language || "";
  const code = tag.split("-")[0]?.toLowerCase();
  return code && /^[a-z]{2}$/.test(code) ? code : undefined;
}
