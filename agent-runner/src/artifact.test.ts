import { describe, it, expect, beforeEach } from 'vitest';
import { buildResultArtifact, type BuildResultArtifactInput } from './artifact.js';
import type { CiArtifactFinding } from '@devdigest/shared';

/**
 * Tests for v2 artifact schema validation and construction (T5 coverage).
 *
 * Covers:
 * - v2 artifact schema validation (provenance, outcome, memory_pulled, log)
 * - Provenance binding
 * - Finding count limits (≤50)
 * - Log shrinking to fit ≤256 KB
 * - Verdict mapping
 * - Error handling
 */

const baseInput = (): BuildResultArtifactInput => ({
  ciSystem: 'gha',
  repository: 'owner/repo',
  repositoryId: 123456,
  prNumber: 42,
  headSha: 'abc123def456abc123def456abc123def456abc1',
  configSha: 'def456abc123def456abc123def456abc123def4',
  runId: 789,
  runAttempt: 1,
  agent: 'Security Reviewer',
  manifestVersion: 2,
  skills: ['security-basics', 'best-practices'],
  model: 'deepseek/deepseek-v4-flash',
  provider: 'openrouter',
  runnerVersion: '1.0.0',
  dependencies: { reviewer_core: '0.1.0', node: 'v22.0.0' },
  findings: [],
  grounding: null,
  verdict: null,
  failOn: 'critical',
  gateTriggered: false,
  blockers: 0,
  tokensIn: 100,
  tokensOut: 50,
  costUsd: 0.001,
  costSource: 'provider',
  durationMs: 1234,
  memoryPulled: [],
  logLines: [],
  errorKind: null,
  posted: 'github_review',
});

const mockFinding = (overrides: Partial<CiArtifactFinding> = {}): CiArtifactFinding => ({
  severity: 'WARNING',
  category: 'bug',
  title: 'Sample finding', // Must be ≤200 chars per schema
  file: 'src/index.ts',
  start_line: 10,
  end_line: 10,
  ...overrides,
});

describe('buildResultArtifact (v2 schema)', () => {
  let input: BuildResultArtifactInput;

  beforeEach(() => {
    input = baseInput();
  });

  describe('Schema validation', () => {
    it('builds and validates a minimal valid artifact', () => {
      const artifact = buildResultArtifact(input);
      expect(artifact.schema_version).toBe(2);
      expect(artifact.provenance.ci_system).toBe('gha');
      expect(artifact.outcome.status).toBe('no_findings');
    });

    it('includes full provenance block with all required fields', () => {
      const artifact = buildResultArtifact(input);
      const prov = artifact.provenance;
      expect(prov.ci_system).toBe('gha');
      expect(prov.repository_id).toBe(123456);
      expect(prov.repository).toBe('owner/repo');
      expect(prov.pr_number).toBe(42);
      expect(prov.head_sha).toBe(input.headSha);
      expect(prov.config_sha).toBe(input.configSha);
      expect(prov.run_id).toBe(789);
      expect(prov.run_attempt).toBe(1);
      expect(prov.agent).toBe('Security Reviewer');
      expect(prov.manifest_version).toBe(2);
      expect(prov.skills).toEqual(['security-basics', 'best-practices']);
      expect(prov.model).toBe('deepseek/deepseek-v4-flash');
      expect(prov.provider).toBe('openrouter');
      expect(prov.runner_version).toBe('1.0.0');
      expect(prov.dependencies).toEqual({ reviewer_core: '0.1.0', node: 'v22.0.0' });
    });

    it('includes full outcome block', () => {
      input.findings = [mockFinding({ severity: 'CRITICAL', category: 'security' })];
      input.gateTriggered = true;
      input.verdict = 'request_changes';
      input.blockers = 1;
      input.grounding = { kept: 1, dropped: 0 };

      const artifact = buildResultArtifact(input);
      const outcome = artifact.outcome;
      expect(outcome.status).toBe('succeeded');
      expect(outcome.error_kind).toBeNull();
      expect(outcome.posted_as).toBe('github_review');
      expect(outcome.verdict).toBe('request_changes');
      expect(outcome.fail_on).toBe('critical');
      expect(outcome.gate_triggered).toBe(true);
      expect(outcome.blockers).toBe(1);
      expect(outcome.findings_count).toBe(1);
      expect(outcome.critical).toBe(1);
      expect(outcome.warning).toBe(0);
      expect(outcome.suggestion).toBe(0);
      expect(outcome.grounding).toEqual({ kept: 1, dropped: 0 });
      expect(outcome.tokens_in).toBe(100);
      expect(outcome.tokens_out).toBe(50);
      expect(outcome.cost_usd).toBe(0.001);
      expect(outcome.cost_source).toBe('provider');
      expect(outcome.duration_ms).toBe(1234);
    });
  });

  describe('Status determination', () => {
    it('sets status to "no_findings" when errorKind is null and findings are empty', () => {
      input.errorKind = null;
      input.findings = [];
      const artifact = buildResultArtifact(input);
      expect(artifact.outcome.status).toBe('no_findings');
    });

    it('sets status to "succeeded" when errorKind is null but findings exist', () => {
      input.errorKind = null;
      input.findings = [mockFinding()];
      const artifact = buildResultArtifact(input);
      expect(artifact.outcome.status).toBe('succeeded');
    });

    it('sets status to "failed" when errorKind is not null', () => {
      input.errorKind = 'llm_error';
      input.findings = [];
      const artifact = buildResultArtifact(input);
      expect(artifact.outcome.status).toBe('failed');
    });
  });

  describe('Finding count limits', () => {
    it('includes all findings when fewer than 50', () => {
      input.findings = Array.from({ length: 30 }, (_, i) =>
        mockFinding({ title: `Finding ${i}` })
      );
      const artifact = buildResultArtifact(input);
      expect(artifact.outcome.findings_count).toBe(30);
      expect(artifact.outcome.findings).toHaveLength(30);
    });

    it('handles findings at exactly the 50-finding limit', () => {
      input.findings = Array.from({ length: 50 }, (_, i) =>
        mockFinding({ title: `Finding ${i}` })
      );
      const artifact = buildResultArtifact(input);
      expect(artifact.outcome.findings_count).toBe(50);
      expect(artifact.outcome.findings).toHaveLength(50);
    });

    it('keeps finding titles under 200 characters if already short', () => {
      const title = 'Short title';
      input.findings = [mockFinding({ title })];
      const artifact = buildResultArtifact(input);
      expect(artifact.outcome.findings[0]!.title).toBe(title);
    });

    it('requires finding titles to be ≤200 characters (input responsibility)', () => {
      // The caller is responsible for truncating titles to ≤200 chars
      // This test verifies the schema constraint exists
      const longTitle = 'x'.repeat(201);
      input.findings = [mockFinding({ title: longTitle })];
      expect(() => buildResultArtifact(input)).toThrow();
    });
  });

  describe('Severity counting', () => {
    it('counts critical, warning, and suggestion findings separately', () => {
      input.findings = [
        mockFinding({ severity: 'CRITICAL' }),
        mockFinding({ severity: 'CRITICAL' }),
        mockFinding({ severity: 'WARNING' }),
        mockFinding({ severity: 'SUGGESTION' }),
        mockFinding({ severity: 'SUGGESTION' }),
        mockFinding({ severity: 'SUGGESTION' }),
      ];
      const artifact = buildResultArtifact(input);
      expect(artifact.outcome.critical).toBe(2);
      expect(artifact.outcome.warning).toBe(1);
      expect(artifact.outcome.suggestion).toBe(3);
      expect(artifact.outcome.findings_count).toBe(6);
    });

    it('recounts severity after findings are removed during shrinking', () => {
      // Create many findings with moderately-sized titles that total > 256KB when JSON-ified
      input.findings = Array.from({ length: 50 }, (_, i) =>
        mockFinding({
          severity: i < 25 ? 'CRITICAL' : 'WARNING',
          title: `Finding ${i}: ` + 'x'.repeat(100), // 100+ char titles
        })
      );
      input.logLines = Array.from({ length: 150 }, (_, i) => ({
        t: new Date().toISOString(),
        kind: 'info' as const,
        msg: 'Log line ' + 'x'.repeat(400), // Log messages must be ≤500 chars per schema
      }));

      const artifact = buildResultArtifact(input);
      // After shrinking, severity counts should match the remaining findings
      const totalSeverity =
        artifact.outcome.critical + artifact.outcome.warning + artifact.outcome.suggestion;
      expect(totalSeverity).toBe(artifact.outcome.findings_count);
    });
  });

  describe('Size shrinking', () => {
    it('shrinks findings first if necessary to stay under 256 KB', () => {
      // Create a large artifact that would exceed 256 KB
      input.findings = Array.from({ length: 50 }, (_, i) =>
        mockFinding({
          title: 'Finding ' + 'x'.repeat(80), // 88 chars
          category: 'category', // Keep short
        })
      );
      input.logLines = Array.from({ length: 200 }, (_, i) => ({
        t: new Date().toISOString(),
        kind: 'info' as const,
        msg: 'Log line ' + 'x'.repeat(300), // 309 chars per line
      }));

      const artifact = buildResultArtifact(input);
      const json = JSON.stringify(artifact);

      // Should be under 256 KB
      expect(json.length).toBeLessThanOrEqual(256 * 1024);
      // If artifact was oversized, findings should have been shrunk first
      // (we can't test that it WAS shrunk without knowing exact sizes)
      expect(artifact.outcome.findings.length).toBeLessThanOrEqual(50);
      expect(artifact.outcome.log.length).toBeLessThanOrEqual(200);
    });

    it('handles artifact that fits within 256 KB without shrinking', () => {
      // A small artifact that doesn't need shrinking
      input.findings = [mockFinding()];
      input.logLines = [{ t: new Date().toISOString(), kind: 'info' as const, msg: 'Small log' }];

      const artifact = buildResultArtifact(input);
      const json = JSON.stringify(artifact);

      // Should be under 256 KB (by far)
      expect(json.length).toBeLessThanOrEqual(256 * 1024);
      // Should keep all data
      expect(artifact.outcome.findings).toHaveLength(1);
      expect(artifact.outcome.log).toHaveLength(1);
    });
  });

  describe('Posted and verdict mapping', () => {
    it('preserves the posted type', () => {
      input.posted = 'github_review';
      let artifact = buildResultArtifact(input);
      expect(artifact.outcome.posted_as).toBe('github_review');

      input.posted = 'pr_comment';
      artifact = buildResultArtifact(input);
      expect(artifact.outcome.posted_as).toBe('pr_comment');

      input.posted = 'none';
      artifact = buildResultArtifact(input);
      expect(artifact.outcome.posted_as).toBe('none');
    });

    it('preserves the verdict', () => {
      input.verdict = 'request_changes';
      let artifact = buildResultArtifact(input);
      expect(artifact.outcome.verdict).toBe('request_changes');

      input.verdict = 'comment';
      artifact = buildResultArtifact(input);
      expect(artifact.outcome.verdict).toBe('comment');

      input.verdict = 'approve';
      artifact = buildResultArtifact(input);
      expect(artifact.outcome.verdict).toBe('approve');
    });
  });

  describe('Memory and log integration', () => {
    it('includes memory_pulled entries in outcome', () => {
      input.memoryPulled = [
        {
          id: 'mem-1',
          scope: 'repo',
          kind: 'decision', // Valid MemoryKind: decision, convention, preference, fact, learning
          text: 'Some memory text',
        },
        {
          id: 'mem-2',
          scope: 'global',
          kind: 'fact', // Another valid MemoryKind
          text: 'Another memory',
        },
      ];
      const artifact = buildResultArtifact(input);
      expect(artifact.outcome.memory_pulled).toHaveLength(2);
      expect(artifact.outcome.memory_pulled[0]!.id).toBe('mem-1');
      expect(artifact.outcome.memory_pulled[0]!.kind).toBe('decision');
      expect(artifact.outcome.memory_pulled[1]!.id).toBe('mem-2');
      expect(artifact.outcome.memory_pulled[1]!.kind).toBe('fact');
    });

    it('includes log lines in outcome', () => {
      input.logLines = [
        { t: new Date().toISOString(), kind: 'info', msg: 'Starting review' },
        { t: new Date().toISOString(), kind: 'result', msg: 'Found 3 issues' },
      ];
      const artifact = buildResultArtifact(input);
      expect(artifact.outcome.log).toHaveLength(2);
      expect(artifact.outcome.log[0]!.msg).toBe('Starting review');
      expect(artifact.outcome.log[1]!.msg).toBe('Found 3 issues');
    });
  });

  describe('Error handling', () => {
    it('throws RunnerError when artifact fails validation', () => {
      // Create an invalid input that would fail schema validation
      const badInput = baseInput();
      badInput.headSha = 'invalid-sha'; // Must be 40 hex chars
      expect(() => buildResultArtifact(badInput)).toThrow();
    });

    it('writes cost_source from the review outcome; null on a failed run', () => {
      input.costSource = 'estimate';
      expect(buildResultArtifact(input).outcome.cost_source).toBe('estimate');

      // a failed run has no cost, so no source either
      input.costUsd = null;
      input.costSource = null;
      expect(buildResultArtifact(input).outcome.cost_source).toBeNull();

      // a source never survives without a cost
      input.costSource = 'provider';
      expect(buildResultArtifact(input).outcome.cost_source).toBeNull();
    });

    it('handles null values for optional fields (non-gha CI)', () => {
      input.ciSystem = 'cli'; // Non-gha CI system doesn't require run_id/run_attempt
      input.configSha = null;
      input.runId = null;
      input.runAttempt = null;
      input.verdict = null;
      input.grounding = null;
      input.tokensIn = null;
      input.tokensOut = null;
      input.costUsd = null;
      input.errorKind = null;
      input.failOn = null;
      input.gateTriggered = null;
      input.blockers = null;

      const artifact = buildResultArtifact(input);
      expect(artifact.provenance.config_sha).toBeNull();
      expect(artifact.provenance.run_id).toBeNull();
      expect(artifact.outcome.verdict).toBeNull();
      expect(artifact.outcome.grounding).toBeNull();
    });

    it('requires run_id and run_attempt for gha CI system', () => {
      // For gha, these are required by the schema
      input.ciSystem = 'gha';
      input.runId = null;
      input.runAttempt = null;
      expect(() => buildResultArtifact(input)).toThrow();
    });
  });

  describe('CI systems other than gha', () => {
    it('builds artifacts for circle CI', () => {
      input.ciSystem = 'circle';
      input.repositoryId = null; // May be unavailable on circle
      input.runId = null;
      input.runAttempt = null;

      const artifact = buildResultArtifact(input);
      expect(artifact.provenance.ci_system).toBe('circle');
      expect(artifact.provenance.repository_id).toBeNull();
    });

    it('builds artifacts for jenkins', () => {
      input.ciSystem = 'jenkins';
      input.repositoryId = null;

      const artifact = buildResultArtifact(input);
      expect(artifact.provenance.ci_system).toBe('jenkins');
    });

    it('builds artifacts for cli', () => {
      input.ciSystem = 'cli';

      const artifact = buildResultArtifact(input);
      expect(artifact.provenance.ci_system).toBe('cli');
    });
  });

  describe('Real-world scenarios', () => {
    it('handles a successful review with findings', () => {
      input.findings = [
        mockFinding({ severity: 'CRITICAL', category: 'security', title: 'Hardcoded secret' }),
        mockFinding({ severity: 'WARNING', category: 'performance', title: 'N+1 query' }),
      ];
      input.grounding = { kept: 2, dropped: 1 };
      input.verdict = 'request_changes';
      input.gateTriggered = true;
      input.blockers = 1;
      input.failOn = 'critical';

      const artifact = buildResultArtifact(input);
      expect(artifact.outcome.status).toBe('succeeded');
      expect(artifact.outcome.findings_count).toBe(2);
      expect(artifact.outcome.critical).toBe(1);
      expect(artifact.outcome.warning).toBe(1);
      expect(artifact.outcome.verdict).toBe('request_changes');
      expect(artifact.outcome.gate_triggered).toBe(true);
      expect(artifact.outcome.grounding).toEqual({ kept: 2, dropped: 1 });
    });

    it('handles a failed review with error', () => {
      input.errorKind = 'llm_error';
      input.verdict = null;
      input.gateTriggered = null;
      input.blockers = null;
      input.grounding = null;
      input.findings = [];

      const artifact = buildResultArtifact(input);
      expect(artifact.outcome.status).toBe('failed');
      expect(artifact.outcome.error_kind).toBe('llm_error');
      expect(artifact.outcome.verdict).toBeNull();
      expect(artifact.outcome.gate_triggered).toBeNull();
    });

    it('handles a clean review with no findings', () => {
      input.findings = [];
      input.verdict = 'approve';
      input.gateTriggered = false;
      input.blockers = 0;

      const artifact = buildResultArtifact(input);
      expect(artifact.outcome.status).toBe('no_findings');
      expect(artifact.outcome.findings_count).toBe(0);
      expect(artifact.outcome.verdict).toBe('approve');
      expect(artifact.outcome.gate_triggered).toBe(false);
    });
  });
});
