import type { ApiAgent, ApiRepo } from '../src/api/types.js';

export const REPOS: ApiRepo[] = [
  { id: 'r-up', owner: 'ai-agentic-engineering-neo', name: 'dev-digest', full_name: 'ai-agentic-engineering-neo/dev-digest' },
  { id: 'r-fork', owner: 'PolishchukViacheslav', name: 'dev-digest', full_name: 'PolishchukViacheslav/dev-digest' },
  { id: 'r-acme', owner: 'acme', name: 'payments-api', full_name: 'acme/payments-api' },
];

export const AGENTS: ApiAgent[] = [
  { id: 'a-gen', name: 'General Reviewer', description: 'Broad review', provider: 'openrouter', model: 'm', enabled: true },
  { id: 'a-sec', name: 'Security Reviewer', description: 'x'.repeat(400), provider: 'openrouter', model: 'm', enabled: true },
  { id: 'a-perf', name: 'Performance Reviewer', description: 'Perf', provider: 'openrouter', model: 'm', enabled: false },
];

import type { ApiFinding, ApiReview, ApiRunSummary } from '../src/api/types.js';

export const finding = (over: Partial<ApiFinding>): ApiFinding => ({
  id: 'f',
  severity: 'WARNING',
  category: 'security',
  title: 'T',
  file: 'a.ts',
  start_line: 1,
  end_line: 1,
  rationale: 'why',
  confidence: 1,
  dismissed_at: null,
  ...over,
});

export const review = (over: Partial<ApiReview>): ApiReview => ({
  id: 'rev',
  run_id: 'run-1',
  agent_id: 'a-sec',
  agent_name: 'Security Reviewer',
  verdict: 'request_changes',
  summary: 'Summary',
  score: 40,
  created_at: '2026-12-06T10:00:00Z',
  findings: [],
  ...over,
});

export const run = (over: Partial<ApiRunSummary>): ApiRunSummary => ({
  run_id: 'run-1',
  agent_id: 'a-sec',
  agent_name: 'Security Reviewer',
  status: 'done',
  error: null,
  duration_ms: 1234,
  findings_count: 0,
  ran_at: '2026-12-06T10:00:00Z',
  ...over,
});
