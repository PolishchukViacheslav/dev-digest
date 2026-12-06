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
