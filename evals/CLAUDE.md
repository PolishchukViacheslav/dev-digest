# evals

Harness evals for `.claude/` skills, subagents and the live workflow: vitest + Claude Agent SDK, on the
Claude Code login by default (`EVAL_BACKEND=openrouter` in CI). Engine in `src/` (see `README.md`); cases in
`skills/<name>/`, `agents/<name>/`, `workflow/`. Own install: `pnpm install` here (pnpm 10).

## Commands
- No model: `pnpm typecheck` · `pnpm exec vitest run src` (engine unit tests) · `pnpm eval:quality [skill]`
- One artifact: `pnpm exec vitest run skills/<name>` · `pnpm exec vitest run agents/<name>` · `pnpm eval:workflow`
- Series: `pnpm eval:repeat <path> -n 5 --label <l>` · `pnpm eval:delta <a> <b> [c]` · `pnpm eval:benchmark <path> -n 5`
- New cases: `pnpm eval:scaffold <skill>` / `pnpm eval:scaffold --agent <agent>`

## Gotchas
- Run series one at a time: `eval:repeat` / `eval:benchmark` attribute rows of `results/records.jsonl` by line
  offset, so two series in parallel mix their records. Do not edit the skill/agent under test while a series runs.
- Capture the "before" label BEFORE editing an artifact; it cannot be rebuilt afterwards.
- `skillTask` and the judge run with no tools at all (`tools: []`); `agentTask` gets the agent's declared tools
  minus Write/Edit/Bash, so agent prompts ask for the answer in the reply, not on disk.
- `results/` is gitignored and append-only; each row records model, judge model and the SDK cost estimate.
- Never run the full `pnpm eval` for one change; CI runs only what `scripts/ci-detect.mjs` maps from the diff.
