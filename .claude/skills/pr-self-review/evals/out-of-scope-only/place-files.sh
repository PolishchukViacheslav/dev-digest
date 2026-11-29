#!/usr/bin/env bash
# Throwaway git repo in the run directory: the repo's skills and agents (evals removed so graders never leak),
# a committed base, then a staged change for /pr-self-review --staged.
set -eu
case_dir="$(cd "$(dirname "$0")" && pwd)"
src="$(cd "$case_dir/../../../../.." && pwd)"
mkdir -p .claude
cp -R "$src/.claude/skills" "$src/.claude/agents" .claude/
rm -rf .claude/skills/*/evals
w() { mkdir -p "$(dirname "$1")"; cat > "$1"; }

w docs/notes.md <<'EOF'
# Notes

Release checklist lives here.
EOF
w reviewer-core/src/limits.ts <<'EOF'
export const MAX_PR_BODY_CHARS = 4000;
EOF
git init -q -b main
git add -A
git -c user.email=eval@example.com -c user.name=eval -c commit.gpgsign=false commit -q -m base

w docs/notes.md <<'EOF'
# Notes

Release checklist lives here. Tag the release after the changelog is merged.
EOF
w reviewer-core/src/limits.ts <<'EOF'
export const MAX_PR_BODY_CHARS = 6000;
EOF
git add -A
