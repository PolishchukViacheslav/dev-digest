// Application ring: depends on ports + domain only. Makes no model calls.
import type {
  EvalCase,
  EvalCaseCreate,
  EvalCaseInputDraft,
  EvalCasePatch,
  EvalCasePreview,
  EvalCaseSummary,
  EvalFindingCaseDraft,
  EvalFrozenInput,
  EvalManualCaseCreate,
} from '@devdigest/shared';
import { AppError, NotFoundError } from '../../../platform/errors.js';
import { CASE_RUN_LOOKBACK, DRAFT_CASE_ID, MAX_CASES_PER_AGENT } from '../constants.js';
import { validateExpectationAgainstInput } from '../domain/expectation.js';
import { buildFrozenInput, draftExpectation, proposeCaseName } from '../domain/fragment.js';
import { latestResults } from '../domain/last-result.js';
import { buildManualInput } from '../domain/manual-input.js';
import { toOwner } from '../domain/owner.js';
import type {
  EvalCaseServiceDeps,
  EvalDraftInput,
  EvalDraftSource,
  EvalFinding,
  EvalOwner,
  EvalOwnerRef,
  SnapshotCase,
} from '../ports.js';

type Prepared = Omit<EvalCasePreview, 'existing_case_id'> & { decision: 'accepted' | 'dismissed' };

/**
 * Eval cases of an owner (agent or skill; a bare string is an agent id). Also builds the validated drafts that
 * Run case executes without storing them (EvalDraftSource, A15).
 */
export class EvalCaseService implements EvalDraftSource {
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
    if ((await this.deps.cases.countByOwner(workspaceId, agentId)) >= MAX_CASES_PER_AGENT) {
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

  /** New eval case typed in the case editor (EP-AC39): source null, input normalised, files from the diff. */
  async createManual(workspaceId: string, ownerRef: EvalOwnerRef, body: EvalManualCaseCreate): Promise<EvalCase> {
    const owner = toOwner(ownerRef);
    await this.requireOwner(workspaceId, owner);
    const input = this.manualInput(body.input);
    this.assertValid(body.expectation, input);
    if ((await this.deps.cases.countByOwner(workspaceId, owner)) >= MAX_CASES_PER_AGENT) {
      throw new AppError('case_limit', `An owner can have at most ${MAX_CASES_PER_AGENT} eval cases.`, 422);
    }
    const result = await this.deps.cases.insert(
      {
        workspaceId,
        agentId: owner.kind === 'agent' ? owner.id : null,
        skillId: owner.kind === 'skill' ? owner.id : null,
        name: body.name,
        expectation: body.expectation,
        input,
        notes: body.notes ?? null,
        source: null,
        sourceFindingId: null,
        now: this.deps.now(),
      },
      MAX_CASES_PER_AGENT,
    );
    if ('limitReached' in result || 'conflictCaseId' in result) {
      throw new AppError('case_limit', `An owner can have at most ${MAX_CASES_PER_AGENT} eval cases.`, 422);
    }
    return result;
  }

  /** Cases with their latest outcome: suite result or single-case run, whichever finished last (EP-AC35). */
  async list(workspaceId: string, ownerRef: EvalOwnerRef): Promise<EvalCaseSummary[]> {
    const owner = toOwner(ownerRef);
    await this.requireOwner(workspaceId, owner);
    const [cases, outcomes] = await Promise.all([
      this.deps.cases.list(workspaceId, owner),
      this.outcomes(workspaceId, owner),
    ]);
    return cases.map((c) => ({ ...c, last_result: outcomes.get(c.id) ?? null }));
  }

  /** One case with its frozen input and its latest outcome (the case editor's "Last run" banner). */
  async get(workspaceId: string, ownerRef: EvalOwnerRef, caseId: string): Promise<EvalCase> {
    const owner = toOwner(ownerRef);
    const found = await this.find(workspaceId, owner, caseId);
    const outcomes = await this.outcomes(workspaceId, owner);
    return { ...found, last_result: outcomes.get(found.id) ?? null };
  }

  private async find(workspaceId: string, owner: EvalOwner, caseId: string): Promise<EvalCase> {
    await this.requireOwner(workspaceId, owner);
    const found = await this.deps.cases.get(workspaceId, owner, caseId);
    if (!found) throw new NotFoundError('Eval case not found');
    return found;
  }

  /** Case id → latest outcome: suite result or single-case run, whichever finished last. */
  private async outcomes(workspaceId: string, owner: EvalOwner) {
    const [latest, caseRuns] = await Promise.all([
      this.deps.runs.latestFinished(workspaceId, owner),
      this.deps.runs.latestCaseRuns(workspaceId, owner, CASE_RUN_LOOKBACK),
    ]);
    return latestResults(
      latest
        ? {
            runId: latest.summary.id,
            finishedAt: latest.summary.finished_at ?? latest.summary.started_at,
            results: latest.results,
          }
        : null,
      caseRuns,
    );
  }

  /** The input of a case built from a finding stays frozen (EP-AC40); manual and curated inputs may change. */
  async update(workspaceId: string, ownerRef: EvalOwnerRef, caseId: string, patch: EvalCasePatch): Promise<EvalCase> {
    const owner = toOwner(ownerRef);
    const current = await this.find(workspaceId, owner, caseId);
    let input: EvalFrozenInput | undefined;
    if (patch.input !== undefined) {
      if (current.source !== null) {
        throw new AppError('input_frozen', 'The input of a case built from a finding cannot be edited.', 422, {
          field: 'input',
        });
      }
      input = this.manualInput(patch.input);
    }
    // The expectation must fit the input the case will have after the patch.
    if (patch.expectation || input) this.assertValid(patch.expectation ?? current.expectation, input ?? current.input);
    const updated = await this.deps.cases.update(
      workspaceId,
      owner,
      caseId,
      {
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.expectation !== undefined ? { expectation: patch.expectation } : {}),
        ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
        ...(input !== undefined ? { input } : {}),
      },
      this.deps.now(),
    );
    if (!updated) throw new NotFoundError('Eval case not found');
    return updated;
  }

  async remove(workspaceId: string, ownerRef: EvalOwnerRef, caseId: string): Promise<void> {
    const owner = toOwner(ownerRef);
    await this.requireOwner(workspaceId, owner);
    if (!(await this.deps.cases.remove(workspaceId, owner, caseId))) {
      throw new NotFoundError('Eval case not found');
    }
  }

  /** A manual draft for Run case (A15): validated like a save, never stored. */
  async manualDraft(workspaceId: string, owner: EvalOwner, draft: EvalDraftInput): Promise<SnapshotCase> {
    await this.requireOwner(workspaceId, owner);
    const input = this.manualInput(draft.input);
    this.assertValid(draft.expectation, input);
    return { id: DRAFT_CASE_ID, name: draft.name, expectation: draft.expectation, input };
  }

  /** The preview's draft with the edited name and expectation (EP-AC34). Nothing is stored. */
  async findingDraft(
    workspaceId: string,
    findingId: string,
    draft: EvalFindingCaseDraft,
  ): Promise<{ agentId: string; snapshot: SnapshotCase }> {
    const { prepared } = await this.prepare(workspaceId, findingId);
    this.assertValid(draft.expectation, prepared.draft.input);
    return {
      agentId: prepared.agent.id,
      snapshot: { id: DRAFT_CASE_ID, name: draft.name, expectation: draft.expectation, input: prepared.draft.input },
    };
  }

  private async requireOwner(workspaceId: string, owner: EvalOwner): Promise<void> {
    if (owner.kind === 'agent') {
      if (!(await this.deps.agents.get(workspaceId, owner.id))) throw new NotFoundError('Agent not found');
      return;
    }
    if (!(await this.deps.skills?.get(workspaceId, owner.id))) throw new NotFoundError('Skill not found');
  }

  private manualInput(draft: EvalCaseInputDraft): EvalFrozenInput {
    const built = buildManualInput(draft);
    if (!built.ok) throw new AppError('invalid_input', built.reason, 422, { field: built.field });
    return built.input;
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
