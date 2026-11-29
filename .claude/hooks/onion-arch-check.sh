#!/usr/bin/env bash
# PostToolUse hook (Edit|Write|MultiEdit) — Onion Architecture guard for server/src.
# Rules: server/.dependency-cruiser.cjs · Why/how to fix: .claude/skills/onion-architecture/SKILL.md
#
# Cruises ONLY the edited file (+ its direct imports). Violations already listed in
# server/.dependency-cruiser-known-violations.json are ignored, so legacy code does not block;
# a NEW violation exits 2 → Claude Code feeds stderr back to the model, which must fix it.
set -u

root="$(cd "$(dirname "$0")/../.." && pwd)"
input="$(cat)"

if command -v jq >/dev/null 2>&1; then
  file="$(printf '%s' "$input" | jq -r '.tool_input.file_path // .tool_response.filePath // empty' 2>/dev/null)"
else
  file="$(printf '%s' "$input" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const j=JSON.parse(s);process.stdout.write((j.tool_input&&j.tool_input.file_path)||(j.tool_response&&j.tool_response.filePath)||"")}catch{}})' 2>/dev/null)"
fi
[ -n "${file:-}" ] || exit 0
case "$file" in /*) ;; *) file="$root/$file" ;; esac

case "$file" in
  "$root"/server/src/db/migrations/*|*.d.ts) exit 0 ;;
  "$root"/server/src/*.ts) ;;
  *) exit 0 ;;
esac
[ -f "$file" ] || exit 0

server="$root/server"
depcruise="$server/node_modules/.bin/depcruise"
[ -x "$depcruise" ] || exit 0 # deps not installed → never block on tooling

rel="${file#"$server"/}"
out="$(cd "$server" && "$depcruise" "$rel" --config .dependency-cruiser.cjs --ignore-known --max-depth 1 --output-type err-long 2>&1)"
code=$?
[ "$code" -eq 0 ] && exit 0

{
  echo "Onion Architecture: new layer violation in server/$rel"
  echo "$out"
  echo "Fix the dependency direction (see .claude/skills/onion-architecture/SKILL.md). Do NOT add it to the baseline."
} >&2
exit 2
