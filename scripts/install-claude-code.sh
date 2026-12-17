#!/usr/bin/env bash
# Installs gemini-bridge for Claude Code (all projects): MCP server + skill + subagent.
set -euo pipefail
DIR="$(cd "$(dirname "$0")/.." && pwd)"

command -v node >/dev/null || { echo "Node.js 20+ is required: https://nodejs.org"; exit 1; }
command -v claude >/dev/null || { echo "Claude Code CLI not found: https://code.claude.com"; exit 1; }

if [ -z "${GEMINI_API_KEY:-}" ]; then
  read -r -s -p "Gemini API key (https://aistudio.google.com/apikey): " GEMINI_API_KEY; echo
fi
[ -n "$GEMINI_API_KEY" ] || { echo "No key given."; exit 1; }

(cd "$DIR" && npm install --omit=dev --no-audit --no-fund)

claude mcp remove gemini -s user >/dev/null 2>&1 || true
claude mcp add gemini -s user -e GEMINI_API_KEY="$GEMINI_API_KEY" -- node "$DIR/src/index.js"

mkdir -p "$HOME/.claude/skills/gemini" "$HOME/.claude/agents"
cp "$DIR/claude/skills/gemini/SKILL.md" "$HOME/.claude/skills/gemini/SKILL.md"
cp "$DIR/claude/agents/gemini.md" "$HOME/.claude/agents/gemini.md"

echo
echo "Done. Start Claude Code and try: \"Génère avec Nano Banana un logo de café en 1:1\""
echo "Check the connection with: claude mcp list"
