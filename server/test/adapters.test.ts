import { describe, it, expect } from 'vitest';
import { Review } from '@devdigest/shared';
import {
  MockLLMProvider,
  MockGitClient,
  MockGitHubClient,
  MockCodeIndex,
  MockEmbedder,
} from '../src/adapters/mocks.js';
import { assemblePrompt } from '../src/platform/prompt.js';
import { groundFindings } from '../src/platform/grounding.js';
import { estimateCost, priceBookCost } from '../src/adapters/llm/pricing.js';
import { AnthropicProvider } from '../src/adapters/llm/anthropic.js';
import { OpenAIProvider } from '../src/adapters/llm/openai.js';

describe('mock adapters (no network)', () => {
  it('MockGitClient.diff parses into hunks with new line numbers', async () => {
    const git = new MockGitClient();
    const diff = await git.diff();
    expect(diff.files[0]!.path).toBe('src/config.ts');
    expect(diff.files[0]!.hunks[0]!.newLineNumbers.length).toBeGreaterThan(0);
  });

  it('MockGitHubClient records posted reviews and opened PRs', async () => {
    const gh = new MockGitHubClient();
    await gh.postReview({ owner: 'a', name: 'b' }, 482, { body: 'x', event: 'COMMENT' });
    expect(gh.posted).toHaveLength(1);
    const { url } = await gh.openPullRequest({ owner: 'a', name: 'b' }, {
      title: 't',
      head: 'h',
      base: 'main',
      body: 'b',
    });
    expect(url).toContain('github.com');
  });

  it('MockCodeIndex + MockEmbedder return deterministic shapes', async () => {
    const ci = new MockCodeIndex();
    expect((await ci.symbols({ owner: 'a', name: 'b' }))[0]!.name).toBe('rateLimit');
    const emb = await new MockEmbedder().embed(['a', 'b']);
    expect(emb[0]!).toHaveLength(1536);
  });
});

describe('structured review pipeline (mock LLM → grounding)', () => {
  it('runs assemble → completeStructured(Review) → groundFindings end-to-end', async () => {
    // a fixture review where one finding is grounded and one is hallucinated
    const fixture = {
      verdict: 'request_changes',
      summary: 'secret key committed',
      score: 38,
      findings: [
        {
          id: 'f1',
          severity: 'CRITICAL',
          category: 'security',
          title: 'Hardcoded Stripe secret key',
          file: 'src/config.ts',
          start_line: 11,
          end_line: 11,
          rationale: 'sk_live in diff',
          confidence: 0.98,
          kind: 'finding',
        },
        {
          id: 'f-hallucinated',
          severity: 'WARNING',
          category: 'bug',
          title: 'phantom finding on a line not in the diff',
          file: 'src/config.ts',
          start_line: 999,
          end_line: 999,
          rationale: 'not real',
          confidence: 0.3,
          kind: 'finding',
        },
      ],
    };
    const llm = new MockLLMProvider('openai', { structured: fixture });
    const git = new MockGitClient();
    const diff = await git.diff();

    const { messages } = assemblePrompt({
      system: 'security reviewer',
      diff: diff.raw,
      task: 'Review PR #482',
    });
    const result = await llm.completeStructured({
      model: 'gpt-4.1',
      schema: Review,
      schemaName: 'Review',
      messages,
    });
    expect(result.data.findings).toHaveLength(2);

    const grounded = groundFindings(result.data.findings, diff);
    expect(grounded.kept).toHaveLength(1); // the real one survives
    expect(grounded.kept[0]!.id).toBe('f1');
    expect(grounded.dropped[0]!.finding.id).toBe('f-hallucinated');
    expect(llm.calls.find((c) => c.method === 'completeStructured')).toBeTruthy();
  });
});

describe('pricing / cost discipline', () => {
  it('estimates cost for known models and returns null for unknown', () => {
    expect(estimateCost('gpt-4o-mini', 1_000_000, 0)).toBeCloseTo(0.15, 5);
    expect(estimateCost('some-future-model', 1000, 1000)).toBeNull();
  });

  it('Anthropic and OpenAI adapters mark price-book cost as estimate, null without a price', async () => {
    expect(priceBookCost('gpt-4o-mini', 1_000_000, 0)).toEqual({ costUsd: expect.closeTo(0.15, 5), costSource: 'estimate' });
    expect(priceBookCost('some-future-model', 10, 10)).toEqual({ costUsd: null, costSource: null });

    const schema = Review;
    const review = { verdict: 'comment', summary: 's', score: 50, findings: [] };
    // swap the private SDK client for a fake (the adapters keep it private on purpose)
    const withClient = <T extends object>(p: T, client: unknown): T =>
      Object.assign(p as unknown as { client: unknown }, { client }) as unknown as T;

    const openai = withClient(new OpenAIProvider('k'), {
      chat: {
        completions: {
          create: async () => ({
            choices: [{ message: { content: JSON.stringify(review) } }],
            usage: { prompt_tokens: 1000, completion_tokens: 1000 },
          }),
        },
      },
    });
    const anthropic = withClient(new AnthropicProvider('k'), {
      messages: {
        create: async () => ({
          content: [{ type: 'tool_use', id: 't', name: 'Review', input: review }, { type: 'text', text: 'hi' }],
          usage: { input_tokens: 1000, output_tokens: 1000 },
        }),
      },
    });
    const messages = [{ role: 'user' as const, content: 'hi' }];

    for (const [provider, known] of [
      [openai, 'gpt-4o-mini'],
      [anthropic, 'claude-3-5-haiku-latest'],
    ] as const) {
      const structured = await provider.completeStructured({ model: known, schema, schemaName: 'Review', messages });
      expect(structured.costSource).toBe('estimate');
      expect(structured.costUsd).not.toBeNull();
      expect((await provider.complete({ model: known, messages })).costSource).toBe('estimate');

      // an unpriced model: cost unknown and no source, never an invented zero
      const unknown = await provider.completeStructured({ model: 'unpriced-model', schema, schemaName: 'Review', messages });
      expect(unknown.costUsd).toBeNull();
      expect(unknown.costSource).toBeNull();
      expect((await provider.complete({ model: 'unpriced-model', messages })).costSource).toBeNull();
    }
  });

  it('MockLLMProvider returns the configured cost source (estimate by default)', async () => {
    const req = { model: 'm', messages: [{ role: 'user' as const, content: 'x' }] };
    expect((await new MockLLMProvider('openai').complete(req)).costSource).toBe('estimate');
    expect((await new MockLLMProvider('openai', { costSource: 'provider' }).complete(req)).costSource).toBe('provider');
    expect((await new MockLLMProvider('openai', { costSource: null }).complete(req)).costSource).toBeNull();
  });
});
