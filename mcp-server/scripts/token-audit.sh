#!/usr/bin/env bash
# Token audit for devdigest-mcp (L04 lab): runs Claude Code's /context headless
# in each MCP configuration and prints one markdown table row per run.
#
#   ./mcp-server/scripts/token-audit.sh          # from the repo root
#
# Needs: the DevDigest API on :3001, Docker (GitHub MCP image), `gh auth login`.
# The GitHub token is read from `gh auth token` into the environment only.
set -euo pipefail
cd "$(dirname "$0")/../.."
AUDIT=mcp-server/audit
EMPTY=$(mktemp -t mcp-empty).json
echo '{"mcpServers":{}}' > "$EMPTY"
export GITHUB_PERSONAL_ACCESS_TOKEN="${GITHUB_PERSONAL_ACCESS_TOKEN:-$(gh auth token)}"

run() { # label, tool-search setting ("" = default), config
  local label="$1" ts="$2" cfg="$3" out
  if [ -n "$ts" ]; then
    out=$(ENABLE_TOOL_SEARCH="$ts" claude -p "/context" --mcp-config "$cfg" --strict-mcp-config 2>&1)
  else
    out=$(env -u ENABLE_TOOL_SEARCH claude -p "/context" --mcp-config "$cfg" --strict-mcp-config 2>&1)
  fi
  LABEL="$label" TS="${ts:-default (on)}" python3 -I -c '
import os, re, sys
text = sys.stdin.read()
def row(name):
    m = re.search(r"^\| " + re.escape(name) + r" \| ([^|]+) \|", text, re.M)
    return m.group(1).strip() if m else "0"
total = re.search(r"\*\*Tokens:\*\* ([^ ]+)", text)
per = {}
for s in re.findall(r"^\| mcp__(\w+?)__\w+ \| \w+ \|", text, re.M):
    per[s] = per.get(s, 0) + 1
counts = ", ".join(k + " " + str(v) for k, v in sorted(per.items())) or "-"
cells = [os.environ["LABEL"], os.environ["TS"], counts, row("MCP tools"), row("MCP tools (deferred)"),
         row("MCP server instructions"), total.group(1) if total else "?"]
print("| " + " | ".join(cells) + " |")
' <<< "$out"
}

echo "| Configuration | ENABLE_TOOL_SEARCH | Tools listed in /context | MCP tools (loaded) | MCP tools (deferred) | Server instructions | Total context |"
echo "|---|---|---|---|---|---|---|"
run "Baseline, no MCP"                                  ""      "$EMPTY"
run "devdigest-mcp"                                     ""      "$AUDIT/devdigest.mcp.json"
run "devdigest-mcp"                                     "false" "$AUDIT/devdigest.mcp.json"
run "devdigest + GitHub MCP, all toolsets"              "false" "$AUDIT/devdigest-github-full.mcp.json"
run "devdigest + GitHub MCP, all toolsets"              ""      "$AUDIT/devdigest-github-full.mcp.json"
run "devdigest + GitHub MCP, repos,pull_requests, read-only" "false" "$AUDIT/devdigest-github-readonly.mcp.json"
run "devdigest + GitHub MCP, repos,pull_requests, read-only" ""      "$AUDIT/devdigest-github-readonly.mcp.json"
rm -f "$EMPTY"
