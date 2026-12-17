// Smoke test: runs the server (stdio and HTTP) against a local fake Gemini API.
import http from "node:http";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Jimp } from "jimp";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const png = await new Jimp({ width: 2048, height: 2048, color: 0x3366ffff }).getBuffer("image/png");
const seen = [];
const fake = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    seen.push({ url: req.url, key: req.headers["x-goog-api-key"], body: body && JSON.parse(body) });
    res.setHeader("content-type", "application/json");
    if (req.url.startsWith("/v1beta/models?")) {
      return res.end(JSON.stringify({ models: [{ name: "models/gemini-3.1-flash-image", displayName: "Nano Banana 2", supportedGenerationMethods: ["generateContent"] }] }));
    }
    if (req.url.includes("image")) {
      return res.end(JSON.stringify({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: "Here you go" }, { inlineData: { mimeType: "image/png", data: png.toString("base64") } }] } }] }));
    }
    res.end(JSON.stringify({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: "thinking", thought: true }, { text: "Bonjour depuis Gemini" }] }, groundingMetadata: { groundingChunks: [{ web: { title: "Ex", uri: "https://example.com" } }] } }] }));
  });
});
await new Promise((r) => fake.listen(0, r));
const base = `http://127.0.0.1:${fake.address().port}/v1beta`;
const outDir = mkdtempSync(path.join(os.tmpdir(), "gb-"));
const env = { ...process.env, GEMINI_API_KEY: "test-key", GEMINI_API_BASE: base, GEMINI_OUTPUT_DIR: outDir };
const entry = path.join(import.meta.dirname, "..", "src", "index.js");
const ok = (c, m) => { if (!c) { console.error("FAIL:", m); process.exit(1); } console.log("ok -", m); };

async function exercise(client, label, local) {
  const tools = (await client.listTools()).tools.map((t) => t.name).sort();
  ok(tools.join() === "gemini_ask,gemini_image,gemini_models", `${label}: tools listed ${tools}`);
  let r = await client.callTool({ name: "gemini_ask", arguments: { prompt: "salut", google_search: true } });
  ok(r.content[0].text.includes("Bonjour depuis Gemini") && !r.content[0].text.includes("thinking") && r.content[0].text.includes("example.com"), `${label}: ask returns text + sources`);
  const last = seen.at(-1);
  ok(last.key === "test-key" && last.url.includes("gemini-pro-latest") && last.body.tools?.[0]?.google_search, `${label}: ask request shape`);
  r = await client.callTool({ name: "gemini_image", arguments: { prompt: "un chat bleu", aspect_ratio: "16:9", quality: "pro", images: ["data:image/png;base64," + png.toString("base64")] } });
  ok(!r.isError && r.content[1].type === "image" && r.content[1].mimeType === "image/jpeg", `${label}: image returns preview`);
  const req = seen.at(-1);
  ok(req.url.includes("gemini-3-pro-image") && req.body.generationConfig.imageConfig.aspectRatio === "16:9" && req.body.contents[0].parts[0].inline_data, `${label}: image request shape`);
  const prev = await Jimp.read(Buffer.from(r.content[1].data, "base64"));
  ok(prev.width === 1024, `${label}: preview downscaled to ${prev.width}px`);
  if (local) {
    const file = r.content[0].text.match(/- (\/.*\.png)/)?.[1];
    ok(file && existsSync(file), `${label}: full image saved at ${file}`);
  } else {
    r = await client.callTool({ name: "gemini_ask", arguments: { prompt: "x", files: ["/etc/passwd"] } });
    ok(r.isError && r.content[0].text.includes("Local paths are disabled"), `${label}: local files refused in remote mode`);
  }
  r = await client.callTool({ name: "gemini_models", arguments: { filter: "image" } });
  ok(r.content[0].text.includes("gemini-3.1-flash-image"), `${label}: models listed`);
}

// stdio
const stdio = new Client({ name: "smoke", version: "1" });
await stdio.connect(new StdioClientTransport({ command: process.execPath, args: [entry], env, stderr: "ignore" }));
await exercise(stdio, "stdio", true);
await stdio.close();

// no key -> clear error
const nokey = new Client({ name: "smoke", version: "1" });
const envNoKey = { ...env }; delete envNoKey.GEMINI_API_KEY; delete envNoKey.GOOGLE_API_KEY;
await nokey.connect(new StdioClientTransport({ command: process.execPath, args: [entry], env: envNoKey, stderr: "ignore" }));
const nk = await nokey.callTool({ name: "gemini_ask", arguments: { prompt: "x" } });
ok(nk.isError && nk.content[0].text.includes("GEMINI_API_KEY"), "missing key gives a clear error");
await nokey.close();

// http
const secret = "s".repeat(32);
const srv = spawn(process.execPath, [entry, "--http"], { env: { ...env, MCP_SECRET: secret, PORT: "18787" }, stdio: ["ignore", "ignore", "pipe"] });
await new Promise((r) => srv.stderr.on("data", (d) => String(d).includes("listening") && r()));
ok((await fetch("http://127.0.0.1:18787/mcp/wrong", { method: "POST" })).status === 404, "http: wrong secret rejected");
const hc = new Client({ name: "smoke", version: "1" });
await hc.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:18787/mcp/${secret}`)));
await exercise(hc, "http", false);
await hc.close();
srv.kill();
fake.close();
console.log("\nAll smoke tests passed.");
