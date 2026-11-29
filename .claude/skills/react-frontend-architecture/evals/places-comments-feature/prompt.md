---
tags: [react-frontend-architecture, writing]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

On the PR detail page in the DevDigest client (/Users/vp/vp_developer/dreams/dev-digest/client) I need a Comments panel: it lists the PR's comments from GET /pulls/:prId/comments (returns an array of { id, author, body, created_at }) and has a small form that adds one via POST /pulls/:prId/comments with { body }. After posting, the list should refresh. Build it and put every piece where it belongs in our codebase.
