/* Test data for the Multi-Agent Review page (imported by *.test.tsx only). */
import type { Agent, AgentColumn, FindingRecord, MultiAgentRun, ReviewRecord } from "@devdigest/shared";

export function makeAgent(id: string, name: string, enabled = true): Agent {
  return {
    id,
    name,
    description: `${name} agent`,
    provider: "openai",
    model: "gpt-4.1",
    system_prompt: "",
    enabled,
    version: 1,
    strategy: "single-pass",
    ci_fail_on: "critical",
    repo_intel: true,
  } as Agent;
}

export function makeColumn(
  runId: string,
  agentId: string,
  name: string,
  patch: Partial<AgentColumn> = {},
): AgentColumn {
  return {
    run_id: runId,
    agent_id: agentId,
    agent_name: name,
    provider: "openai",
    model: "gpt-4.1",
    status: "done",
    error: null,
    verdict: "comment",
    score: 82,
    summary: `${name} summary`,
    duration_ms: 8200,
    tokens_in: 100,
    tokens_out: 20,
    cost_usd: 0.06,
    findings: [],
    ...patch,
  };
}

export function makeRun(patch: Partial<MultiAgentRun> = {}): MultiAgentRun {
  return {
    id: "mr1",
    pr_id: "pr1",
    pr_number: 482,
    pr_title: "Add rate limiter",
    repo_id: "repo1",
    repo_full_name: "acme/api",
    ran_at: "2026-12-20T10:00:00.000Z",
    status: "done",
    agent_count: 2,
    total_duration_ms: 9100,
    total_cost_usd: 0.12,
    cost_complete: true,
    columns: [
      makeColumn("r1", "a1", "Security", {
        findings: [
          {
            id: "f1",
            severity: "CRITICAL",
            category: "security",
            title: "SQL injection",
            file: "src/db.ts",
            start_line: 12,
          },
        ],
      }),
      makeColumn("r2", "a2", "Style", { score: 95 }),
    ],
    conflicts: [
      {
        file: "src/db.ts",
        line: 12,
        end_line: 14,
        title: "SQL injection",
        divergent: true,
        takes: [
          {
            agent_id: "a1",
            persona: "Security",
            verdict: "CRITICAL",
            note: "SQL injection",
            finding_ids: ["f1"],
          },
          { agent_id: "a2", persona: "Style", verdict: "ignored", note: "", finding_ids: [] },
        ],
      },
      {
        file: "src/api.ts",
        line: 3,
        end_line: 3,
        title: "Unused import",
        divergent: false,
        takes: [
          {
            agent_id: "a1",
            persona: "Security",
            verdict: "SUGGESTION",
            note: "Unused import",
            finding_ids: ["f2"],
          },
          {
            agent_id: "a2",
            persona: "Style",
            verdict: "SUGGESTION",
            note: "Unused import",
            finding_ids: ["f3"],
          },
        ],
      },
    ],
    ...patch,
  };
}

export function makeFinding(id: string, patch: Partial<FindingRecord> = {}): FindingRecord {
  return {
    id,
    review_id: "rev1",
    severity: "CRITICAL",
    category: "security",
    title: "SQL injection",
    file: "src/db.ts",
    start_line: 12,
    end_line: 14,
    rationale: "User input reaches the query.",
    suggestion: "Use a parameterised query.",
    confidence: 0.9,
    accepted_at: null,
    dismissed_at: null,
    ...patch,
  };
}

export function makeReview(runId: string, findings: FindingRecord[]): ReviewRecord {
  return {
    id: `rev-${runId}`,
    pr_id: "pr1",
    agent_id: "a1",
    run_id: runId,
    agent_name: "Security",
    kind: "review",
    verdict: "comment",
    summary: "summary",
    score: 82,
    model: "gpt-4.1",
    created_at: "2026-12-20T10:00:00.000Z",
    findings,
  };
}
