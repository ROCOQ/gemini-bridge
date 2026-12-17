// Minimal client for the official Gemini API (generativelanguage.googleapis.com).
// Auth: GEMINI_API_KEY (or GOOGLE_API_KEY), created in Google AI Studio.

import { readFile } from "node:fs/promises";
import path from "node:path";

const API_BASE =
  process.env.GEMINI_API_BASE || "https://generativelanguage.googleapis.com/v1beta";

export const DEFAULTS = {
  textModel: process.env.GEMINI_TEXT_MODEL || "gemini-pro-latest",
  fastTextModel: process.env.GEMINI_FAST_MODEL || "gemini-flash-latest",
  imageModel: process.env.GEMINI_IMAGE_MODEL || "gemini-3.1-flash-image",
  proImageModel: process.env.GEMINI_PRO_IMAGE_MODEL || "gemini-3-pro-image",
};

const MAX_INLINE_BYTES = 20 * 1024 * 1024; // Gemini inline-data request limit

const MIME_BY_EXT = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".heic": "image/heic",
  ".heif": "image/heif",
  ".pdf": "application/pdf",
  ".mp3": "audio/mp3",
  ".wav": "audio/wav",
  ".m4a": "audio/aac",
  ".aac": "audio/aac",
  ".ogg": "audio/ogg",
  ".flac": "audio/flac",
  ".mp4": "video/mp4",
  ".mov": "video/mov",
  ".webm": "video/webm",
  ".mpeg": "video/mpeg",
  ".txt": "text/plain",
  ".md": "text/md",
  ".csv": "text/csv",
  ".html": "text/html",
  ".json": "application/json",
};

export class GeminiError extends Error {}

function apiKey() {
  const key = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!key) {
    throw new GeminiError(
      "No Gemini API key configured. Set GEMINI_API_KEY (create one at https://aistudio.google.com/apikey).",
    );
  }
  return key;
}

export function mimeFor(name, fallback = "application/octet-stream") {
  return MIME_BY_EXT[path.extname(name).toLowerCase()] || fallback;
}

/** Turn a local path or an https URL into an inline_data part. */
export async function loadMedia(source, { allowLocal }) {
  let data;
  let mime;
  if (/^https:\/\//i.test(source)) {
    const res = await fetch(source, { redirect: "follow" });
    if (!res.ok) throw new GeminiError(`Could not download ${source}: HTTP ${res.status}`);
    data = Buffer.from(await res.arrayBuffer());
    mime = (res.headers.get("content-type") || "").split(";")[0].trim() || mimeFor(new URL(source).pathname);
  } else if (/^data:/i.test(source)) {
    const m = /^data:([^;,]+);base64,(.*)$/is.exec(source);
    if (!m) throw new GeminiError("Unsupported data: URL (must be base64).");
    mime = m[1];
    data = Buffer.from(m[2], "base64");
  } else {
    if (!allowLocal) {
      throw new GeminiError(
        `Local paths are disabled on this server (remote mode). Use an https:// URL or a data: URL instead of "${source}".`,
      );
    }
    const p = source.startsWith("~") ? path.join(process.env.HOME || "", source.slice(1)) : source;
    data = await readFile(p);
    mime = mimeFor(p);
  }
  if (data.length > MAX_INLINE_BYTES) {
    throw new GeminiError(`${source} is larger than 20 MB, which the inline Gemini API limit does not allow.`);
  }
  return { inline_data: { mime_type: mime, data: data.toString("base64") } };
}

async function call(model, body) {
  const url = `${API_BASE}/models/${encodeURIComponent(model)}:generateContent`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": apiKey() },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = json?.error?.message || res.statusText;
    throw new GeminiError(`Gemini API error ${res.status} (model ${model}): ${msg}`);
  }
  return json;
}

function blockedReason(json) {
  const fb = json.promptFeedback?.blockReason;
  if (fb) return `Prompt blocked by Gemini (${fb}).`;
  const fr = json.candidates?.[0]?.finishReason;
  if (fr && !["STOP", "MAX_TOKENS"].includes(fr)) return `Gemini stopped with finishReason=${fr}.`;
  return null;
}

/** Text / multimodal question. Returns { text, sources, model, usage }. */
export async function ask({ prompt, model, system, media = [], googleSearch = false, temperature }) {
  const parts = [...media, { text: prompt }];
  const body = { contents: [{ role: "user", parts }] };
  if (system) body.systemInstruction = { parts: [{ text: system }] };
  if (googleSearch) body.tools = [{ google_search: {} }];
  if (temperature !== undefined) body.generationConfig = { temperature };

  const json = await call(model, body);
  const cand = json.candidates?.[0];
  const text = (cand?.content?.parts || [])
    .filter((p) => typeof p.text === "string" && !p.thought)
    .map((p) => p.text)
    .join("");
  const sources = (cand?.groundingMetadata?.groundingChunks || [])
    .map((c) => c.web)
    .filter(Boolean)
    .map((w) => ({ title: w.title, uri: w.uri }));
  if (!text) throw new GeminiError(blockedReason(json) || "Gemini returned no text.");
  return { text, sources, model, usage: json.usageMetadata };
}

/** Image generation / editing (Nano Banana). Returns { images: [{mime, data:Buffer}], text, model }. */
export async function generateImage({ prompt, model, media = [], aspectRatio, imageSize }) {
  const generationConfig = { responseModalities: ["TEXT", "IMAGE"] };
  const imageConfig = {};
  if (aspectRatio) imageConfig.aspectRatio = aspectRatio;
  if (imageSize) imageConfig.imageSize = imageSize;
  if (Object.keys(imageConfig).length) generationConfig.imageConfig = imageConfig;

  const json = await call(model, {
    contents: [{ role: "user", parts: [...media, { text: prompt }] }],
    generationConfig,
  });
  const parts = json.candidates?.[0]?.content?.parts || [];
  const images = parts
    .map((p) => p.inlineData || p.inline_data)
    .filter(Boolean)
    .filter((d) => !d.thought)
    .map((d) => ({ mime: d.mimeType || d.mime_type || "image/png", data: Buffer.from(d.data, "base64") }));
  const text = parts
    .filter((p) => typeof p.text === "string" && !p.thought)
    .map((p) => p.text)
    .join("");
  if (!images.length) throw new GeminiError(blockedReason(json) || `No image returned. Model said: ${text || "(nothing)"}`);
  return { images, text, model };
}

export async function listModels() {
  const out = [];
  let pageToken;
  do {
    const url = new URL(`${API_BASE}/models`);
    url.searchParams.set("pageSize", "1000");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const res = await fetch(url, { headers: { "x-goog-api-key": apiKey() } });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new GeminiError(`Gemini API error ${res.status}: ${json?.error?.message || res.statusText}`);
    for (const m of json.models || []) {
      if (!(m.supportedGenerationMethods || []).includes("generateContent")) continue;
      out.push({ id: m.name.replace(/^models\//, ""), name: m.displayName, description: m.description });
    }
    pageToken = json.nextPageToken;
  } while (pageToken);
  return out;
}
