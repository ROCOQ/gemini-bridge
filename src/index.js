#!/usr/bin/env node
// gemini-bridge: MCP server giving Claude access to Gemini text models and Nano Banana images.
//   Local (Claude Code / Claude Desktop):  node src/index.js            (stdio)
//   Remote (claude.ai custom connector):   node src/index.js --http     (Streamable HTTP)

import { timingSafeEqual } from "node:crypto";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer, VERSION } from "./server.js";

const httpMode = process.argv.includes("--http") || process.env.MCP_TRANSPORT === "http";

if (!httpMode) {
  const server = createServer({ allowLocalFiles: true, saveImages: process.env.GEMINI_SAVE_IMAGES !== "false" });
  await server.connect(new StdioServerTransport());
  console.error(`gemini-bridge ${VERSION} running on stdio`);
} else {
  const { StreamableHTTPServerTransport } = await import("@modelcontextprotocol/sdk/server/streamableHttp.js");
  const { default: express } = await import("express");

  const secret = process.env.MCP_SECRET || "";
  if (secret.length < 24) {
    console.error("Refusing to start: set MCP_SECRET to a random string of at least 24 characters (e.g. `openssl rand -hex 24`).");
    process.exit(1);
  }
  const port = Number(process.env.PORT || 8787);
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "30mb" })); // room for base64 images passed as data: URLs

  const sameSecret = (given) => {
    const a = Buffer.from(String(given || ""));
    const b = Buffer.from(secret);
    return a.length === b.length && timingSafeEqual(a, b);
  };

  app.get("/health", (_req, res) => res.json({ ok: true, version: VERSION }));

  app.all("/mcp/:secret", async (req, res) => {
    if (!sameSecret(req.params.secret)) return res.status(404).end();
    if (req.method !== "POST") {
      return res.status(405).set("Allow", "POST").json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed." }, id: null });
    }
    // Stateless: one server + transport per request.
    const server = createServer({ allowLocalFiles: false, saveImages: false });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => {
      transport.close();
      server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      console.error(err);
      if (!res.headersSent) {
        res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Internal server error" }, id: null });
      }
    }
  });

  app.listen(port, () => console.error(`gemini-bridge ${VERSION} listening on :${port} (endpoint /mcp/<MCP_SECRET>)`));
}
