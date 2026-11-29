import { describe, expect, it } from 'vitest';
import { SmartDiffRole } from '@devdigest/shared';
import { classifyFile } from '../src/modules/smart-diff/helpers.js';
import { SMART_DIFF_ROLE_ORDER } from '../src/modules/smart-diff/constants.js';

// Same cases as the client table (DiffTab/helpers.test.ts) — the two classifiers must agree.
describe('classifyFile — path → role (first matching rule wins)', () => {
  it.each([
    ['server/src/modules/reviews/service.ts', 'core'],
    ['client/src/app/page.tsx', 'core'],
    ['pnpm-lock.yaml', 'boilerplate'],
    ['client/pnpm-lock.yaml', 'boilerplate'],
    ['package-lock.json', 'boilerplate'],
    ['dist/index.js', 'boilerplate'],
    ['src/api.generated.ts', 'boilerplate'],
    // snapshot rule sits above the tests rule
    ['src/__tests__/__snapshots__/x.snap', 'boilerplate'],
    ['__tests__/__snapshots__/x.snap', 'boilerplate'],
    ['server/test/triage-helpers.test.ts', 'tests'],
    ['client/src/lib/format.test.ts', 'tests'],
    ['server/src/x.it.test.ts', 'tests'],
    ['e2e/flows/review.ts', 'tests'],
    // tests rule sits above docs → a README inside e2e/ is tests (deliberate)
    ['e2e/README.md', 'tests'],
    ['client/src/components/triage-list/index.ts', 'wiring'],
    ['client/next.config.ts', 'wiring'],
    ['tsconfig.base.json', 'wiring'],
    ['.github/workflows/ci.yml', 'wiring'],
    // .claude/** sits above docs → agent/skill markdown is wiring
    ['.claude/skills/security/SKILL.md', 'wiring'],
    ['docs/plans/smart-diff.md', 'docs'],
    ['README.md', 'docs'],
    ['server/CLAUDE.md', 'docs'],
    ['LICENSE', 'docs'],
  ])('%s → %s', (path, role) => {
    expect(classifyFile(path)).toBe(role);
  });

  it('the display order covers every SmartDiffRole exactly once', () => {
    expect([...SMART_DIFF_ROLE_ORDER].sort()).toEqual([...SmartDiffRole.options].sort());
    expect(new Set(SMART_DIFF_ROLE_ORDER).size).toBe(SMART_DIFF_ROLE_ORDER.length);
  });
});
