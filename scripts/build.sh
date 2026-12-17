#!/usr/bin/env bash
# Builds dist/gemini-bridge.mcpb (Claude Desktop) and dist/gemini-skill.zip (claude.ai skill upload).
set -euo pipefail
cd "$(dirname "$0")/.."
npm install --omit=dev --no-audit --no-fund
mkdir -p dist
npx -y @anthropic-ai/mcpb pack . dist/gemini-bridge.mcpb
(cd claude/skills && rm -f ../../dist/gemini-skill.zip && zip -qr ../../dist/gemini-skill.zip gemini)
ls -lh dist
