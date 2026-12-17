---
name: gemini
description: Use Google Gemini and Nano Banana through the gemini-bridge connector. Use when the user asks for Gemini, a "second opinion" from another model, Nano Banana, or to create, edit, retouch or combine an image (photo, illustration, logo, mockup, thumbnail, infographic); also for very long documents, video or audio analysis, or fresh facts that need Google Search grounding. Needs the gemini_ask / gemini_image tools (MCP server "gemini").
---

# Gemini & Nano Banana

The tools come from the **gemini-bridge** MCP server. Their names end in
`gemini_ask`, `gemini_image` and `gemini_models` (in Claude Code:
`mcp__gemini__gemini_ask`, etc.). If none is available, tell the user the
connector is not installed and point them to the gemini-bridge README.

## Which tool

| Need | Tool | Tips |
|---|---|---|
| New image from a description | `gemini_image` | Write a full scene description, not keywords (subject, setting, style, lighting, framing). Set `aspect_ratio` for the target (16:9 slides/YouTube, 9:16 stories, 1:1 posts, 4:5 Instagram). |
| Edit / retouch an existing image | `gemini_image` with `images` | Say exactly what changes and what must stay the same ("keep the face and pose identical, change only the background to…"). |
| Combine several images (product + scene, character consistency) | `gemini_image` with up to 14 `images` | Refer to them by order: "the person in image 1 wearing the jacket from image 2". |
| Text inside the image, infographics, diagrams, 2K/4K | `gemini_image` with `quality: "pro"` | Put the exact text in quotes in the prompt. |
| Second opinion, review, brainstorm | `gemini_ask` (`model: "pro"`) | Give Gemini the full context it needs: it does not see this conversation. |
| Recent facts, news, prices | `gemini_ask` with `google_search: true` | Keep the sources it returns and cite them. |
| Long PDF, video, audio, many images | `gemini_ask` with `files` | Local absolute paths work in Claude Code / Desktop; on claude.ai use https:// or data: URLs. |
| Quick, cheap task | `gemini_ask` with `model: "flash"` | |
| A model id fails or a newer model exists | `gemini_models` | Then pass the exact id in `model`. |

## Rules

- Gemini does not see the conversation: always send a self-contained prompt.
- Don't send secrets, passwords or private data the user didn't ask you to share with Google.
- After an image is made, tell the user where the full-resolution file was
  saved (the tool result lists the path) and offer one or two concrete edits.
- When you relay Gemini's answer, say it comes from Gemini, and add your own
  view where you disagree or can check it.
- If the tool returns a quota or billing error, report it as is; don't retry in a loop.
