#!/usr/bin/env bash
# Extracts the PR routes as they were before the client was migrated to this skill's rules (commit b0c9bf6),
# so the case keeps testing the same problems after the live code was fixed.
set -eu
dir='client/src/app/repos/[repoId]/pulls'
repo="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
git -C "$repo" archive --prefix="$dir/" "b0c9bf6:$dir" | tar -x
