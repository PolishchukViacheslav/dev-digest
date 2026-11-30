---
tags: [react-frontend-architecture, judgment]
max_turns: 30
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Write, Bash]
---

FindingsTab.tsx on the PR page (client/src/app/repos/[repoId]/pulls/[number]/_components/FindingsTab) is around 180 lines and keeps growing. Should I split it, and how? Also, the PR list's findings column (PRFindings) and the run timeline on the PR page both need the same "count findings by severity" logic. Where should that helper live? The PR routes of the DevDigest client are in ./client/src/app/repos/[repoId]/pulls in your working directory; base the plan on those files only. Give me a concrete plan in plan.md and don't change any code yet.
