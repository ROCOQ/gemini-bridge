import { mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Jimp } from "jimp";
import { z } from "zod";
import { ask, DEFAULTS, generateImage, GeminiError, listModels, loadMedia } from "./gemini.js";

export const VERSION = "1.0.0";

const PREVIEW_MAX_PX = Number(process.env.GEMINI_PREVIEW_MAX_PX || 1024);

function outputDir() {
  return process.env.GEMINI_OUTPUT_DIR || path.join(os.homedir(), "Pictures", "gemini-bridge");
}

function slug(text) {
  return (
    text
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40) || "image"
  );
}

/** JPEG preview small enough for every MCP client's tool-result limit. */
async function preview(buf) {
  try {
    const img = await Jimp.read(buf);
    img.scaleToFit({ w: PREVIEW_MAX_PX, h: PREVIEW_MAX_PX });
    return { data: (await img.getBuffer("image/jpeg", { quality: 82 })).toString("base64"), mimeType: "image/jpeg" };
  } catch {
    return { data: buf.toString("base64"), mimeType: "image/png" };
  }
}

function errorResult(err) {
  const msg = err instanceof GeminiError ? err.message : `Unexpected error: ${err?.message || err}`;
  return { isError: true, content: [{ type: "text", text: msg }] };
}

const filesSchema = z
  .array(z.string())
  .max(14)
  .optional();

/**
 * @param {{ allowLocalFiles: boolean, saveImages: boolean }} opts
 *   allowLocalFiles/saveImages are true for local (stdio) use and false for the remote connector.
 */
export function createServer({ allowLocalFiles, saveImages }) {
  const server = new McpServer({ name: "gemini-bridge", version: VERSION });
  const fileHint = allowLocalFiles
    ? "Absolute local file paths, https:// URLs or data: URLs"
    : "https:// URLs or base64 data: URLs (local paths are not readable by this remote server)";

  server.registerTool(
    "gemini_ask",
    {
      title: "Ask Gemini",
      description:
        "Send a prompt to Google Gemini and return its answer. Use for a second opinion, " +
        "long-context or multimodal analysis (images, PDFs, audio, video), or up-to-date answers " +
        "with Google Search grounding. Pick model 'pro' for hard reasoning, 'flash' for speed, " +
        "or pass an exact model id.",
      inputSchema: {
        prompt: z.string().min(1).describe("The question or instructions for Gemini."),
        model: z
          .string()
          .optional()
          .describe(`'pro' (default, ${DEFAULTS.textModel}), 'flash' (${DEFAULTS.fastTextModel}) or an exact Gemini model id.`),
        system: z.string().optional().describe("Optional system instruction."),
        files: filesSchema.describe(`${fileHint} of files to attach (images, PDF, audio, video, text). Max 20 MB each.`),
        google_search: z.boolean().optional().describe("Ground the answer with Google Search and return the sources."),
        temperature: z.number().min(0).max(2).optional(),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ prompt, model, system, files, google_search, temperature }) => {
      try {
        const id = !model || model === "pro" ? DEFAULTS.textModel : model === "flash" ? DEFAULTS.fastTextModel : model;
        const media = await Promise.all((files || []).map((f) => loadMedia(f, { allowLocal: allowLocalFiles })));
        const r = await ask({ prompt, model: id, system, media, googleSearch: google_search, temperature });
        let text = r.text;
        if (r.sources.length) {
          text += "\n\nSources:\n" + r.sources.map((s) => `- [${s.title}](${s.uri})`).join("\n");
        }
        text += `\n\n_(model: ${r.model})_`;
        return { content: [{ type: "text", text }] };
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    "gemini_image",
    {
      title: "Generate or edit an image with Nano Banana",
      description:
        "Create a new image from a text prompt, or edit / combine existing images, with Google's " +
        "Nano Banana image models. To edit, pass the source image(s) in 'images' and describe the change " +
        "in 'prompt' (e.g. 'remove the background', 'put this product on a marble table'). " +
        "Use quality 'pro' (Nano Banana Pro) for text in images, infographics or 2K/4K output.",
      inputSchema: {
        prompt: z.string().min(1).describe("Description of the image to create, or of the edit to apply."),
        images: filesSchema.describe(`${fileHint} of input images to edit or use as references (up to 14).`),
        aspect_ratio: z
          .enum(["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9"])
          .optional()
          .describe("Output aspect ratio. Default: model's choice (square, or same as the input image)."),
        quality: z
          .enum(["fast", "pro"])
          .optional()
          .describe(`'fast' (default, ${DEFAULTS.imageModel}) or 'pro' (${DEFAULTS.proImageModel}).`),
        size: z.enum(["1K", "2K", "4K"]).optional().describe("Output resolution, where the model supports it."),
        model: z.string().optional().describe("Exact model id; overrides 'quality'."),
        filename: z.string().optional().describe("Base file name for the saved image (no extension)."),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    },
    async ({ prompt, images, aspect_ratio, quality, size, model, filename }) => {
      try {
        const id = model || (quality === "pro" ? DEFAULTS.proImageModel : DEFAULTS.imageModel);
        const media = await Promise.all((images || []).map((f) => loadMedia(f, { allowLocal: allowLocalFiles })));
        const r = await generateImage({ prompt, model: id, media, aspectRatio: aspect_ratio, imageSize: size });

        const content = [];
        const saved = [];
        if (saveImages) await mkdir(outputDir(), { recursive: true });
        for (const [i, img] of r.images.entries()) {
          if (saveImages) {
            const ext = img.mime.includes("jpeg") ? "jpg" : img.mime.split("/")[1] || "png";
            const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
            const name = `${slug(filename || prompt)}-${stamp}${r.images.length > 1 ? `-${i + 1}` : ""}.${ext}`;
            const file = path.join(outputDir(), name);
            await writeFile(file, img.data);
            saved.push(file);
          }
          content.push({ type: "image", ...(await preview(img.data)) });
        }
        const lines = [];
        if (saved.length) lines.push("Saved full-resolution image(s):", ...saved.map((f) => `- ${f}`));
        if (r.text) lines.push("", `Model note: ${r.text}`);
        lines.push("", `_(model: ${r.model})_`);
        content.unshift({ type: "text", text: lines.join("\n").trim() });
        return { content };
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    "gemini_models",
    {
      title: "List Gemini models",
      description: "List the Gemini model ids this API key can use (to pick a 'model' for the other tools).",
      inputSchema: {
        filter: z.string().optional().describe("Only models whose id contains this text, e.g. 'image' or 'pro'."),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ filter }) => {
      try {
        const models = (await listModels()).filter((m) => !filter || m.id.includes(filter.toLowerCase()));
        const text =
          `Defaults: text=${DEFAULTS.textModel}, fast=${DEFAULTS.fastTextModel}, ` +
          `image=${DEFAULTS.imageModel}, pro image=${DEFAULTS.proImageModel}\n\n` +
          models.map((m) => `- ${m.id} — ${m.name}`).join("\n");
        return { content: [{ type: "text", text }] };
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  return server;
}
