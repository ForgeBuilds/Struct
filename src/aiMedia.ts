/*
 * Model-backed media editing (the "non-local" capabilities).
 *
 * Local editing is canvas/ffmpeg work (see components/MediaEditor.tsx). Things
 * like background removal, object erase, inpainting or upscaling need a
 * generative image model, so this module calls the image-output endpoints of
 * the providers Struct is already connected to:
 *   - Google (Gemini image models, e.g. gemini-2.5-flash-image)
 *   - OpenRouter (any image-output chat model)
 *   - OpenAI (Responses API with the image_generation tool)
 *
 * Everything here is plain JSON over providerFetch, so it works through the
 * same main-process transport as chat requests (no CORS, no multipart).
 */

import { invoke } from "./native";
import { providerFetch } from "./providerConnection";
import {
  downloadToWorkspace,
  fetchAsDataUrl,
  hasHiggsfieldClientConfig,
  submitGeneration,
  waitForJob,
} from "./higgsfield";
import type { AISettings, ProviderId } from "./types";

export interface AiImageEditResult {
  /** data: URL of the edited image (png/jpeg). */
  dataUrl: string;
  /** The model that produced it. */
  model: string;
  provider: ProviderId | "higgsfield";
}

/** Providers with a JSON image-editing endpoint wired here. */
const SUPPORTED: Partial<Record<ProviderId, string>> = {
  // Gemini image models accept an input image inline and return an edited one.
  google: "gemini-2.5-flash-image",
  // OpenRouter routes to image-output models (Gemini image family works well).
  openrouter: "google/gemini-2.5-flash-image",
  // Responses API + image_generation tool.
  openai: "gpt-image-1",
};

export function aiImageEditModel(s: AISettings, override?: string): string | null {
  if (override && override.trim()) return override.trim();
  return SUPPORTED[s.provider] ?? null;
}

export function aiImageEditSupport(s: AISettings): { supported: boolean; hint: string } {
  if (SUPPORTED[s.provider]) {
    return { supported: true, hint: `AI edits use ${SUPPORTED[s.provider]} via ${s.provider}.` };
  }
  return {
    supported: false,
    hint:
      "AI editing needs a cloud image model. Switch the model in the prompt bar to a Google (Gemini image), OpenRouter or OpenAI model with your API key connected, then retry. Local models only do the canvas/ffmpeg edits.",
  };
}

function mimeOf(dataUrl: string): string {
  const m = /^data:([^;]+);/.exec(dataUrl);
  return m ? m[1] : "image/png";
}

function base64Of(dataUrl: string): string {
  return dataUrl.replace(/^data:[^,]*,/, "");
}

function baseUrl(s: AISettings): string {
  return (s.baseUrl || "").replace(/\/+$/, "");
}

async function postJson(url: string, headers: Record<string, string>, body: unknown): Promise<unknown> {
  const res = await providerFetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  const text = await res.text().catch(() => "");
  if (!res.ok) {
    let detail = text.trim().slice(0, 300);
    try {
      const parsed = JSON.parse(text) as { error?: { message?: string } | string; message?: string; detail?: string };
      detail =
        (typeof parsed.error === "object" ? parsed.error?.message : parsed.error) ??
        parsed.message ??
        parsed.detail ??
        detail;
    } catch {
      /* plain-text error body */
    }
    if (res.status === 401 || res.status === 403) {
      detail += " (check the API key for this provider in Settings → AI)";
    }
    throw new Error(`${url.replace(/\?.*$/, "")} failed (${res.status}): ${detail}`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("The provider returned a non-JSON response for the AI edit.");
  }
}

interface GeminiPart {
  text?: string;
  inlineData?: { mimeType?: string; data?: string };
  inline_data?: { mime_type?: string; data?: string };
}

async function editWithGoogle(s: AISettings, image: string, prompt: string, model: string): Promise<string> {
  const url = `${baseUrl(s)}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(s.apiKey)}`;
  const json = (await postJson(url, {}, {
    contents: [
      {
        role: "user",
        parts: [
          { text: prompt },
          { inline_data: { mime_type: mimeOf(image), data: base64Of(image) } },
        ],
      },
    ],
    generationConfig: { responseModalities: ["TEXT", "IMAGE"] },
  })) as { candidates?: Array<{ content?: { parts?: GeminiPart[] } }>; error?: { message?: string } };

  const parts = json.candidates?.[0]?.content?.parts ?? [];
  for (const part of parts) {
    const inline = part.inlineData ?? part.inline_data;
    const data = inline?.data;
    if (data) {
      const mime = (inline as { mimeType?: string; mime_type?: string }).mimeType
        ?? (inline as { mimeType?: string; mime_type?: string }).mime_type
        ?? "image/png";
      return `data:${mime};base64,${data}`;
    }
  }
  const text = parts.find((p) => p.text)?.text;
  throw new Error(
    `The model returned no image${text ? ` (it said: ${text.slice(0, 200)})` : ""}. Try a more specific prompt or a different image model.`,
  );
}

async function editWithOpenRouter(s: AISettings, image: string, prompt: string, model: string): Promise<string> {
  const url = `${baseUrl(s)}/chat/completions`;
  const json = (await postJson(url, { Authorization: `Bearer ${s.apiKey}` }, {
    model,
    modalities: ["image", "text"],
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: prompt },
          { type: "image_url", image_url: { url: image } },
        ],
      },
    ],
  })) as {
    choices?: Array<{
      message?: {
        images?: Array<{ image_url?: { url?: string } }>;
        content?: string | Array<{ type?: string; image_url?: { url?: string }; text?: string }>;
      };
    }>;
  };
  const message = json.choices?.[0]?.message;
  const fromImages = message?.images?.find((i) => i.image_url?.url)?.image_url?.url;
  if (fromImages) return fromImages;
  if (Array.isArray(message?.content)) {
    const part = message.content.find((c) => c.image_url?.url);
    if (part?.image_url?.url) return part.image_url.url;
  }
  const text = typeof message?.content === "string" ? message.content : undefined;
  throw new Error(
    `The model returned no image${text ? ` (it said: ${text.slice(0, 200)})` : ""}. Pick an image-output model (e.g. google/gemini-2.5-flash-image) or a more specific prompt.`,
  );
}

async function editWithOpenAI(s: AISettings, image: string, prompt: string, model: string): Promise<string> {
  const url = `${baseUrl(s)}/responses`;
  const json = (await postJson(url, { Authorization: `Bearer ${s.apiKey}` }, {
    model: "gpt-4.1-mini",
    input: [
      {
        role: "user",
        content: [
          { type: "input_text", text: prompt },
          { type: "input_image", image_url: image },
        ],
      },
    ],
    tools: [{ type: "image_generation", model }],
  })) as { output?: Array<{ type?: string; result?: string }> };
  const call = (json.output ?? []).find((o) => o.type === "image_generation_call" && typeof o.result === "string");
  if (call?.result) return `data:image/png;base64,${call.result}`;
  throw new Error("The image generation tool returned no image. Try a more specific prompt.");
}

/* ── Generation from any capable provider ─────────────────────────────── */

/** Text-to-image generation support for the current provider. */
export function aiImageGenerationModel(s: AISettings, override?: string): string | null {
  if (override && override.trim()) return override.trim();
  if (s.provider === "openai") return "gpt-image-1";
  if (s.provider === "google") return "gemini-2.5-flash-image";
  if (s.provider === "openrouter") return "google/gemini-2.5-flash-image";
  return null;
}

/**
 * Generate an image from text using whichever backend is available:
 * the current provider if it has image models (OpenAI / Google / OpenRouter),
 * otherwise Higgsfield when connected. Returns a data URL.
 */
export async function generateImageAny(
  s: AISettings,
  prompt: string,
  modelOverride?: string,
): Promise<AiImageEditResult> {
  const text = prompt.trim();
  if (!text) throw new Error("Describe the image to generate.");
  const model = aiImageGenerationModel(s, modelOverride);

  if (model && s.provider === "openai" && s.apiKey) {
    const json = (await postJson(`${baseUrl(s)}/images/generations`, { Authorization: `Bearer ${s.apiKey}` }, {
      model,
      prompt: text,
      n: 1,
      size: "1024x1024",
    })) as { data?: Array<{ b64_json?: string; url?: string }> };
    const first = json.data?.[0];
    if (first?.b64_json) return { dataUrl: `data:image/png;base64,${first.b64_json}`, model, provider: "openai" };
    if (first?.url) {
      const dataUrl = await fetchAsDataUrl(first.url);
      if (dataUrl) return { dataUrl, model, provider: "openai" };
    }
    throw new Error("The image model returned no image.");
  }
  if (model && s.provider === "google" && s.apiKey) {
    const url = `${baseUrl(s)}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(s.apiKey)}`;
    const json = (await postJson(url, {}, {
      contents: [{ role: "user", parts: [{ text: text }] }],
      generationConfig: { responseModalities: ["TEXT", "IMAGE"] },
    })) as { candidates?: Array<{ content?: { parts?: GeminiPart[] } }> };
    const parts = json.candidates?.[0]?.content?.parts ?? [];
    for (const part of parts) {
      const inline = part.inlineData ?? part.inline_data;
      if (inline?.data) {
        const mime = (inline as { mimeType?: string }).mimeType ?? "image/png";
        return { dataUrl: `data:${mime};base64,${inline.data}`, model, provider: "google" };
      }
    }
    throw new Error(`The model returned no image${parts.find((p) => p.text)?.text ? `: ${String(parts.find((p) => p.text)?.text).slice(0, 200)}` : ""}.`);
  }
  if (model && s.provider === "openrouter" && s.apiKey) {
    const json = (await postJson(`${baseUrl(s)}/chat/completions`, { Authorization: `Bearer ${s.apiKey}` }, {
      model,
      modalities: ["image", "text"],
      messages: [{ role: "user", content: text }],
    })) as { choices?: Array<{ message?: { images?: Array<{ image_url?: { url?: string } }> } }> };
    const url = json.choices?.[0]?.message?.images?.[0]?.image_url?.url;
    if (url) return { dataUrl: url, model, provider: "openrouter" };
    throw new Error("The model returned no image. Pick an image-output model.");
  }

  // Fallback: Higgsfield (its own balance, works for any chat provider).
  if (hasHiggsfieldClientConfig()) {
    const submitted = await submitGeneration("soul", { prompt: text });
    const job = await waitForJob(submitted.requestId, { timeoutMs: 240_000 });
    if (job.status !== "completed" || !job.imageUrls[0]) {
      throw new Error(`Higgsfield generation ${job.status}${job.error ? `: ${job.error}` : ""} (request ${job.requestId}).`);
    }
    const dataUrl = await fetchAsDataUrl(job.imageUrls[0]);
    if (!dataUrl) throw new Error("Could not download the generated image.");
    return { dataUrl, model: "higgsfield/soul", provider: "higgsfield" };
  }
  throw new Error(
    "No image generation backend is available. Connect an OpenAI, Google or OpenRouter API key (with an image model selected) in Settings → AI, or connect Higgsfield in Settings → PlugIns.",
  );
}

export interface AiVideoResult {
  /** Saved file path. */
  path: string;
  model: string;
  provider: string;
}

/**
 * Generate a video from text. Uses Higgsfield (Kling) when connected, else
 * OpenAI's Sora videos API when the provider is OpenAI.
 */
export async function generateVideoAny(
  s: AISettings,
  prompt: string,
  opts: { model?: string; imageUrl?: string; duration?: number } = {},
): Promise<AiVideoResult> {
  const text = prompt.trim();
  if (!text) throw new Error("Describe the video to generate.");

  if (hasHiggsfieldClientConfig()) {
    const imageUrl = opts.imageUrl?.trim() || "";
    const model =
      opts.model === "kling-pro-i2v" || opts.model === "kling-std-i2v" || opts.model === "kling-pro-t2v"
        ? opts.model
        : imageUrl
          ? "kling-pro-i2v"
          : "kling-pro-t2v";
    const params: Record<string, unknown> = { prompt: text };
    if (imageUrl) params.image_url = imageUrl;
    if (opts.duration === 5 || opts.duration === 10) params.duration = opts.duration;
    const submitted = await submitGeneration(model, params);
    const job = await waitForJob(submitted.requestId, { timeoutMs: 600_000 });
    if (job.status !== "completed" || !job.videoUrl) {
      throw new Error(`Higgsfield video ${job.status}${job.error ? `: ${job.error}` : ""} (request ${job.requestId}).`);
    }
    const path = await downloadToWorkspace(job.videoUrl, null, "higgsfield-video");
    return { path, model, provider: "higgsfield" };
  }

  if (s.provider === "openai" && s.apiKey) {
    const model = opts.model?.trim() || "sora-2";
    const created = (await postJson(`${baseUrl(s)}/videos`, { Authorization: `Bearer ${s.apiKey}` }, {
      model,
      prompt: text,
      seconds: opts.duration === 10 ? "10" : "4",
    })) as { id?: string; status?: string; error?: { message?: string } };
    if (!created.id) throw new Error(`Sora returned no video id${created.error?.message ? `: ${created.error.message}` : ""}.`);
    const id = created.id;
    const deadline = Date.now() + 600_000;
    let status = created.status ?? "queued";
    while (status !== "completed" && status !== "failed" && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 5000));
      const poll = (await postJsonGet(`${baseUrl(s)}/videos/${encodeURIComponent(id)}`, s.apiKey)) as { status?: string; error?: { message?: string } };
      status = poll.status ?? status;
      if (status === "failed") throw new Error(`Sora generation failed${poll.error?.message ? `: ${poll.error.message}` : ""}.`);
    }
    if (status !== "completed") throw new Error(`Sora video still ${status} (id ${id}). Check again later.`);
    const path = await invokeDownload(`${baseUrl(s)}/videos/${encodeURIComponent(id)}/content`, s.apiKey);
    return { path, model, provider: "openai" };
  }

  throw new Error(
    "No video generation backend is available. Connect Higgsfield in Settings → PlugIns, or use an OpenAI provider key (Sora).",
  );
}

/** GET variant of postJson (no body). */
async function postJsonGet(url: string, apiKey: string): Promise<unknown> {
  const res = await providerFetch(url, {
    method: "GET",
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  const text = await res.text().catch(() => "");
  if (!res.ok) throw new Error(`Video status check failed (${res.status}): ${text.trim().slice(0, 200)}`);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("The provider returned a non-JSON video status.");
  }
}

/**
 * Download an authenticated binary file through the main process
 * (download_file accepts optional headers). Returns the saved path.
 */
async function invokeDownload(url: string, apiKey: string): Promise<string> {
  return invoke<string>("download_file", { url, headers: { Authorization: `Bearer ${apiKey}` } });
}

/**
 * Edit an image with a generative model. `imageDataUrl` is the current
 * canvas snapshot; the returned data URL is the edited image. Nothing is
 * written to disk here — callers decide where the result goes.
 */
export async function aiEditImage(
  s: AISettings,
  imageDataUrl: string,
  prompt: string,
  modelOverride?: string,
): Promise<AiImageEditResult> {
  if (!imageDataUrl.startsWith("data:image/")) {
    throw new Error("AI editing needs an image snapshot.");
  }
  const text = prompt.trim();
  if (!text) throw new Error("Describe the edit you want (e.g. \"remove the background\").");
  const model = aiImageEditModel(s, modelOverride);
  if (!model) throw new Error(aiImageEditSupport(s).hint);
  if (!s.apiKey) throw new Error("This provider has no API key. Add it in Settings → AI.");

  let dataUrl: string;
  if (s.provider === "google") dataUrl = await editWithGoogle(s, imageDataUrl, text, model);
  else if (s.provider === "openrouter") dataUrl = await editWithOpenRouter(s, imageDataUrl, text, model);
  else if (s.provider === "openai") dataUrl = await editWithOpenAI(s, imageDataUrl, text, model);
  else throw new Error(aiImageEditSupport(s).hint);
  return { dataUrl, model, provider: s.provider };
}
