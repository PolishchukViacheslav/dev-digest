#!/usr/bin/env bash
# One-time setup per clone: point git at the versioned hooks in .githooks/ (pre-commit → pr-self-review).
# core.hooksPath lives in the shared .git/config, so it covers every worktree of this clone.
# Uninstall: git config --unset core.hooksPath
set -eu
root="$(git rev-parse --show-toplevel)"
current="$(git -C "$root" config --get core.hooksPath || true)"
if [ -n "$current" ] && [ "$current" != ".githooks" ]; then
  echo "core.hooksPath is already '$current'; not overriding it. Chain .githooks/pre-commit from there instead." >&2
  exit 1
fi
chmod +x "$root/.githooks/"* "$root/.claude/skills/pr-self-review/scripts/hook.sh"
git -C "$root" config core.hooksPath .githooks
echo "Installed: core.hooksPath=.githooks → pre-commit runs pr-self-review on staged client/src and server/src changes."
echo "Needs: node 22, server deps (pnpm install in server/) and a logged-in claude CLI for the LLM part."
echo "Rollout tip: export PR_SELF_REVIEW_MODE=warn to report without blocking for the first weeks."
