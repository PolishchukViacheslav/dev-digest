// Application ring: depends on ports + domain only. Makes no model calls.
import type {
  EvalCase,
  EvalCaseCreate,
  EvalCasePatch,
  EvalCasePreview,
  EvalCaseSummary,
} from '@devdigest/shared';
import { AppError, NotFoundError } from '../../../platform/errors.js';
import { MAX_CASES_PER_AGENT } from '../constants.js';
import { validateExpectationAgainstInput } from '../domain/expectation.js';
import { buildFrozenInput, draftExpectation, proposeCaseName } from '../domain/fragment.js';
import { lastResultOf } from '../domain/matching.js';
import type { EvalCaseServiceDeps, EvalFinding } from '../ports.js';

type Prepared = Omit<EvalCasePreview, 'existing_case_id'> & { decision: 'accepted' | 'dismissed' };

export class EvalCaseService {
  constructor(private readonly deps: EvalCaseServiceDeps) {}

  /** Nothing is written. */
  async preview(workspaceId: string, findingId: string): Promise<EvalCasePreview> {
    const { prepared, finding } = await this.prepare(workspaceId, findingId);
    const existing = await this.deps.cases.findIdBySource(workspaceId, prepared.agent.id, finding.id);
    const { decision: _decision, ...preview } = prepared;
    return { ...preview, existing_case_id: existing };
  }

  async create(workspaceId: string, findingId: string, body: EvalCaseCreate): Promise<EvalCase> {
    // Re-run the pipeline so the input is frozen at save time.
    const { prepared, finding } = await this.prepare(workspaceId, findingId);
    const agentId = prepared.agent.id;

    const existing = await this.deps.cases.findIdBySource(workspaceId, agentId, finding.id);
    if (existing) {
      throw new AppError('case_exists', 'A case for this finding already exists.', 409, {
        existing_case_id: existing,
      });
    }
    if ((await this.deps.cases.countByAgent(workspaceId, agentId)) >= MAX_CASES_PER_AGENT) {
      throw new AppError('case_limit', `An agent can have at most ${MAX_CASES_PER_AGENT} eval cases.`, 422);
    }
    if (body.expectation.type === 'must_not_flag' && body.confirm_must_not_flag !== true) {
      throw new AppError('confirmation_required', 'A must_not_flag case needs explicit confirmation.', 422, {
        field: 'confirm_must_not_flag',
      });
    }
    this.assertValid(body.expectation, prepared.draft.input);

    // The store re-checks the limit atomically with the insert; the count above only fails fast.
    const result = await this.deps.cases.insert({
      workspaceId,
      agentId,
      name: body.name,
      expectation: body.expectation,
      input: prepared.draft.input,
      notes: body.notes ?? null,
      source: prepared.draft.source,
      sourceFindingId: finding.id,
      now: this.deps.now(),
    }, MAX_CASES_PER_AGENT);
    if ('limitReached' in result) {
      throw new AppError('case_limit', `An agent can have at most ${MAX_CASES_PER_AGENT} eval cases.`, 422);
    }
    if ('conflictCaseId' in result) {
      throw new AppError('case_exists', 'A case for this finding already exists.', 409, {
        existing_case_id: result.conflictCaseId,
      });
    }
    return result;
  }

  async list(workspaceId: string, agentId: string): Promise<EvalCaseSummary[]> {
    await this.requireAgent(workspaceId, agentId);
    const [cases, latest] = await Promise.all([
      this.deps.cases.list(workspaceId, agentId),
      this.deps.runs.latestFinished(workspaceId, agentId),
    ]);
    if (!latest) return cases.map((c) => ({ ...c, last_result: null }));
    const byCase = new Map(latest.results.map((r) => [r.case_id, r]));
    return cases.map((c) => {
      const r = byCase.get(c.id);
      return { ...c, last_result: r ? { run_id: latest.summary.id, ...lastResultOf(r) } : null };
    });
  }

  async get(workspaceId: string, agentId: string, caseId: string): Promise<EvalCase> {
    await this.requireAgent(workspaceId, agentId);
    const found = await this.deps.cases.get(workspaceId, agentId, caseId);
    if (!found) throw new NotFoundError('Eval case not found');
    return found;
  }

  async update(workspaceId: string, agentId: string, caseId: string, patch: EvalCasePatch): Promise<EvalCase> {
    const current = await this.get(workspaceId, agentId, caseId);
    if (patch.expectation) this.assertValid(patch.expectation, current.input);
    const updated = await this.deps.cases.update(
      workspaceId,
      agentId,
      caseId,
      {
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.expectation !== undefined ? { expectation: patch.expectation } : {}),
        ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
      },
      this.deps.now(),
    );
    if (!updated) throw new NotFoundError('Eval case not found');
    return updated;
  }

  async remove(workspaceId: string, agentId: string, caseId: string): Promise<void> {
    await this.requireAgent(workspaceId, agentId);
    if (!(await this.deps.cases.remove(workspaceId, agentId, caseId))) {
      throw new NotFoundError('Eval case not found');
    }
  }

  private async requireAgent(workspaceId: string, agentId: string): Promise<void> {
    if (!(await this.deps.agents.get(workspaceId, agentId))) throw new NotFoundError('Agent not found');
  }

  private assertValid(expectation: EvalCase['expectation'], input: EvalCase['input']): void {
    const check = validateExpectationAgainstInput(expectation, input);
    if (!check.ok) {
      throw new AppError('invalid_expectation', check.reason, 422, { field: check.field });
    }
  }

  private async prepare(
    workspaceId: string,
    findingId: string,
  ): Promise<{ prepared: Prepared; finding: EvalFinding }> {
    const finding = await this.deps.findings.get(workspaceId, findingId);
    if (!finding) throw new NotFoundError('Finding not found');
    if (finding.decision === null) {
      throw new AppError('untriaged', 'Accept or dismiss the finding before turning it into an eval case.', 422);
    }
    const agent = finding.agentId ? await this.deps.agents.get(workspaceId, finding.agentId) : null;
    if (!agent) {
      throw new AppError('no_producing_agent', 'The agent that produced this finding no longer exists.', 422);
    }
    const fileDiff = await this.deps.diffs.fileDiff(finding);
    if (fileDiff === null) {
      throw new AppError('no_diff', 'DevDigest has no diff for this finding.', 422);
    }
    const frozen = buildFrozenInput({
      fileDiff,
      path: finding.file,
      startLine: finding.startLine,
      endLine: finding.endLine,
      prTitle: finding.pr.title,
      prBody: finding.pr.body ?? '',
    });
    if (!frozen.ok) {
      throw new AppError('fragment_too_large', 'The file diff is too large to freeze into a case.', 422);
    }
    const draft = draftExpectation(
      {
        file: finding.file,
        start_line: finding.startLine,
        end_line: finding.endLine,
        severity: finding.severity,
        category: finding.category,
        title: finding.title,
      },
      finding.decision,
    );
    const needsConfirmation = finding.decision === 'dismissed';
    return {
      finding,
      prepared: {
        decision: finding.decision,
        agent: { id: agent.id, name: agent.name },
        draft: {
          name: proposeCaseName(finding.title),
          expectation: draft.expectation,
          input: frozen.input,
          source: {
            finding_id: finding.id,
            review_id: finding.reviewId,
            pr_id: finding.pr.id,
            repo: `${finding.repo.owner}/${finding.repo.name}`,
            pr_number: finding.pr.number,
            decision: finding.decision,
          },
        },
        needs_confirmation: needsConfirmation,
        warnings: [...frozen.warnings, ...draft.warnings],
      },
    };
  }
}
