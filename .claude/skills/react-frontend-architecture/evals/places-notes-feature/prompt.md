---
tags: [react-frontend-architecture, writing]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

On the PR detail page in the DevDigest client (/Users/vp/vp_developer/dreams/dev-digest/client) I need a Notes panel for private reviewer notes: it lists the PR's notes from GET /pulls/:prId/notes (returns an array of { id, body, created_at }) and has a small form that adds one via POST /pulls/:prId/notes with { body }. After posting, the list should refresh. The endpoints are new, so nothing in the client calls them yet. Build it and put every piece where it belongs in our codebase.
