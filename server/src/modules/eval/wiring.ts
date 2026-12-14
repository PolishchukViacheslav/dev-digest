// server/src/modules/eval/wiring.ts — composition root of the eval module.
import type { Container } from '../../platform/container.js';
import { parseUnifiedDiff } from '../../adapters/index.js';
import { EvalCaseService } from './application/case-service.js';
import { EvalReportService } from './application/report-service.js';
import { EvalRunService } from './application/run-service.js';
import { RUN_TIMEOUT_MS } from './constants.js';
import { AgentsEvalSource } from './infrastructure/agent-source.js';
import { GitOrPatchDiffSource } from './infrastructure/diff-source.js';
import { SkillsEvalSource } from './infrastructure/skill-source.js';
import type { ReconcileStale } from './ports.js';
import { DrizzleEvalCaseStore, DrizzleEvalFindingSource, DrizzleEvalRunStore } from './repository.js';

export interface EvalServices {
  cases: EvalCaseService;
  reports: EvalReportService;
  runs: EvalRunService;
}

export interface EvalLogger {
  error(obj: Record<string, unknown>, msg: string): void;
}

/**
 * Builds the three eval services. `logger` receives failures of fire-and-forget background runs.
 * The case service also builds the drafts that Run case executes without storing them.
 */
export function createEvalServices(c: Container, logger?: EvalLogger): EvalServices {
  const caseStore = new DrizzleEvalCaseStore(c.db);
  const runStore = new DrizzleEvalRunStore(c.db);
  const agents = new AgentsEvalSource(c.agentsRepo);
  const skills = new SkillsEvalSource(c.skillStore);
  const diffs = new GitOrPatchDiffSource({
    gitDiff: (repo, base, head) => c.git.diff(repo, base, head),
    prFilePatch: async (prId, path) => {
      const rows = await c.reviewRepo.getPrFiles(prId);
      return rows.find((r) => r.path === path && r.patch != null)?.patch ?? null;
    },
  });
  const now = () => new Date();
  // Finishes runs older than RUN_TIMEOUT_MS: overdue ones and ones orphaned by an API restart (EP-AC26).
  const reconcileStale: ReconcileStale = (workspaceId, owner) =>
    runStore.finishStale(workspaceId, owner, new Date(now().getTime() - RUN_TIMEOUT_MS));
  const cases = new EvalCaseService({
    cases: caseStore,
    runs: runStore,
    agents,
    skills,
    findings: new DrizzleEvalFindingSource(c.db),
    diffs,
    now,
  });

  return {
    cases,
    reports: new EvalReportService({ cases: caseStore, runs: runStore, agents, skills, reconcileStale }),
    runs: new EvalRunService({
      cases: caseStore,
      runs: runStore,
      agents,
      skills,
      drafts: cases,
      getLlm: async (provider) => c.llm(provider),
      parseDiff: parseUnifiedDiff,
      now,
      background: (task) => {
        void task().catch((err: unknown) => {
          logger?.error({ event: 'eval.background_failed', err: err instanceof Error ? err.message : String(err) }, 'eval background task failed');
        });
      },
      verbose: c.config.promptLogVerbose,
      reconcileStale,
    }),
  };
}
