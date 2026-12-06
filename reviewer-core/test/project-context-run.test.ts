import { describe, it, expect } from 'vitest';
import type { LLMProvider, StructuredResult, UnifiedDiff } from '@devdigest/shared';
import { reviewPullRequest, type SpecDoc } from '../src/index.js';

const clean = { verdict: 'approve', summary: 'ok', score: 100, findings: [] };

function countingProvider() {
  const calls: { content: string }[][] = [];
  const llm: LLMProvider = {
    id: 'openrouter',
    async completeStructured<T>(req): Promise<StructuredResult<T>> {
      calls.push(req.messages.map((m) => ({ content: m.content })));
      return {
        data: clean as unknown as T,
        model: req.model,
        tokensIn: 0,
        tokensOut: 0,
        costUsd: 0,
        raw: '',
        attempts: 1,
      };
    },
  } as LLMProvider;
  return { llm, calls };
}

// Two-file diff so 'auto'/'map-reduce' really takes one call per file.
const twoFileDiff = (): UnifiedDiff => {
  const file = (path: string) => ({
    path,
    status: 'modified' as const,
    additions: 1,
    deletions: 0,
    hunks: [],
  });
  const raw = ['a.ts', 'b.ts']
    .map((p) => `diff --git a/${p} b/${p}\n--- a/${p}\n+++ b/${p}\n@@ -1,1 +1,2 @@\n x\n+y`)
    .join('\n');
  return { raw, files: [file('a.ts'), file('b.ts')] } as unknown as UnifiedDiff;
};

const specs: SpecDoc[] = [{ path: 'docs/a.md', content: 'rule: never log secrets' }];

describe('reviewPullRequest with project-context documents', () => {
  for (const strategy of ['single-pass', 'map-reduce'] as const) {
    it(`same number of completeStructured calls with and without specs (${strategy})`, async () => {
      const diff = twoFileDiff();
      const a = countingProvider();
      const b = countingProvider();
      await reviewPullRequest({ systemPrompt: 's', model: 'm', diff, llm: a.llm, strategy });
      const withDocs = await reviewPullRequest({
        systemPrompt: 's',
        model: 'm',
        diff,
        llm: b.llm,
        strategy,
        specs,
      });
      expect(b.calls.length).toBe(a.calls.length);
      expect(b.calls.length).toBe(strategy === 'map-reduce' ? 2 : 1);
      for (const call of b.calls) expect(call[1]!.content).toContain('<untrusted source="docs/a.md">');
      // the trace stores the exact rendered section, heading included
      expect(withDocs.assembly.specs).toBe(
        '## Project context\n<untrusted source="docs/a.md">\nrule: never log secrets\n</untrusted>',
      );
      expect(withDocs.assembly.user).toContain(withDocs.assembly.specs!);
    });
  }
});
