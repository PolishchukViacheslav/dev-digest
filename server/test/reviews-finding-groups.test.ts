// Covers:
// - overlapping findings of similar substance form one group (MAR-AC16)
// - same spot but different substance, or similar substance but no overlap, stay apart
// - grouping is transitive: A~B and B~C group A, B, C although A and C alone do not match
// - grouping is deterministic regardless of input order, and originals are not mutated
// - one take per roster agent: highest severity, "ignored" for a done agent that did not flag, "no_result" otherwise (MAR-AC17)
// - divergent is false only when every agent with a result flagged with one severity
import { describe, it, expect } from 'vitest';
import { groupFindings, type GroupFinding, type RosterRun } from '../src/modules/reviews/domain/finding-groups.js';

const roster: RosterRun[] = [
  { run_id: 'r1', agent_id: 'a1', agent_name: 'Security', status: 'done' },
  { run_id: 'r2', agent_id: 'a2', agent_name: 'Perf', status: 'done' },
  { run_id: 'r3', agent_id: 'a3', agent_name: 'Style', status: 'failed' },
];

const f = (over: Partial<GroupFinding> & Pick<GroupFinding, 'id' | 'run_id'>): GroupFinding => ({
  severity: 'WARNING',
  category: 'bug',
  title: 'Unchecked input reaches query',
  file: 'src/a.ts',
  start_line: 10,
  end_line: 12,
  ...over,
});

describe('groupFindings', () => {
  it('groups overlapping similar findings and keeps different substance or distant lines apart', () => {
    const groups = groupFindings(
      [
        f({ id: '1', run_id: 'r1' }),
        f({ id: '2', run_id: 'r2', start_line: 12, end_line: 14 }), // touching end overlaps
        f({ id: '3', run_id: 'r2', category: 'perf', title: 'Slow nested loop here', start_line: 11, end_line: 11 }),
        f({ id: '4', run_id: 'r1', start_line: 100, end_line: 101 }), // same words, far away
      ],
      roster,
    );
    // contract: 1+2 one group; 3 (other substance) and 4 (other spot) are alone
    const ids = groups.map((g) => g.takes.flatMap((t) => t.finding_ids).sort());
    expect(ids).toEqual([['1', '2'], ['3'], ['4']]);
  });

  it('is transitive: A~B and B~C put A, B and C in one group', () => {
    // A (lines 1-3) and C (lines 5-7) do not overlap; B (3-5) bridges them. Same category throughout.
    const groups = groupFindings(
      [
        f({ id: 'A', run_id: 'r1', start_line: 1, end_line: 3, title: 'alpha' }),
        f({ id: 'B', run_id: 'r2', start_line: 3, end_line: 5, title: 'beta' }),
        f({ id: 'C', run_id: 'r1', start_line: 5, end_line: 7, title: 'gamma' }),
      ],
      roster,
    );
    // contract: one group of three, spanning lines 1..7
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ line: 1, end_line: 7 });
    expect(groups[0]!.takes.flatMap((t) => t.finding_ids).sort()).toEqual(['A', 'B', 'C']);
  });

  it('is deterministic for any input order and does not mutate the input', () => {
    const input = [
      f({ id: '1', run_id: 'r1' }),
      f({ id: '2', run_id: 'r2', file: 'src/b.ts' }),
      f({ id: '3', run_id: 'r2', start_line: 11 }),
    ];
    const before = JSON.stringify(input);
    const forward = groupFindings(input, roster);
    const reversed = groupFindings([...input].reverse(), roster);
    // contract: same groups whatever the order of findings
    expect(reversed).toEqual(forward);
    expect(JSON.stringify(input)).toBe(before);
  });

  it('builds one take per roster agent: highest severity, did not flag, no result', () => {
    const groups = groupFindings(
      [
        f({ id: '1', run_id: 'r1', severity: 'SUGGESTION', title: 'minor input check' }),
        f({ id: '2', run_id: 'r1', severity: 'CRITICAL', title: 'critical input check', start_line: 11 }),
      ],
      roster,
    );
    expect(groups).toHaveLength(1);
    const [security, perf, style] = groups[0]!.takes;
    // contract: the agent that flagged shows its highest severity and that finding's title
    expect(security).toMatchObject({ agent_id: 'a1', verdict: 'CRITICAL', note: 'critical input check' });
    expect(security!.finding_ids.sort()).toEqual(['1', '2']);
    // contract: a done agent that did not flag is "ignored"; a failed one has "no_result"
    expect(perf).toMatchObject({ agent_id: 'a2', verdict: 'ignored', finding_ids: [] });
    expect(style).toMatchObject({ agent_id: 'a3', verdict: 'no_result', finding_ids: [] });
    // contract: an agent ignoring the group is a disagreement
    expect(groups[0]!.divergent).toBe(true);
  });

  it('is not divergent when every agent with a result flagged with the same severity', () => {
    const groups = groupFindings(
      [f({ id: '1', run_id: 'r1' }), f({ id: '2', run_id: 'r2', start_line: 11 })],
      roster,
    );
    // contract: unanimous severity among finished agents; the failed agent does not count
    expect(groups[0]!.divergent).toBe(false);
    // contract: different severities diverge
    const split = groupFindings(
      [f({ id: '1', run_id: 'r1' }), f({ id: '2', run_id: 'r2', start_line: 11, severity: 'CRITICAL' })],
      roster,
    );
    expect(split[0]!.divergent).toBe(true);
  });

  it('ignores findings whose run is not in the roster', () => {
    // contract: only roster runs take part
    expect(groupFindings([f({ id: 'x', run_id: 'other' })], roster)).toEqual([]);
  });
});
