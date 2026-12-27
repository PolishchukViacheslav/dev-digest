// Covers OpenRouterProvider.completeStructured cost reporting through an injected fetch (no network):
// - every attempt reports usage.cost -> costSource 'provider' with the summed charge
// - a reprompt attempt without usage.cost -> 'estimate' from the injected price book
// - no usage.cost and no price book -> costUsd null, costSource null
import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { OpenRouterProvider } from '../src/llm/openrouter.js';

const Schema = z.object({ ok: z.boolean() });

/** A fetch that answers each request with the next chat-completion body. */
function fakeFetch(bodies: unknown[]): typeof fetch {
  let i = 0;
  return (async () =>
    new Response(JSON.stringify(bodies[i++]), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })) as unknown as typeof fetch;
}

function completion(content: string, usage: Record<string, number>) {
  return {
    id: 'x',
    object: 'chat.completion',
    created: 0,
    model: 'm',
    choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content } }],
    usage,
  };
}

const request = {
  model: 'm',
  schema: Schema,
  schemaName: 'Out',
  messages: [{ role: 'user' as const, content: 'hi' }],
  maxRetries: 2,
};

describe('OpenRouterProvider cost source', () => {
  it('reports provider / estimate / null per call through the injected fetch', async () => {
    const priceBook = (_m: string, tokensIn: number, tokensOut: number) => (tokensIn + tokensOut) / 1000;

    // one attempt, charge reported
    const provider = new OpenRouterProvider('k', {
      fetch: fakeFetch([completion('{"ok":true}', { prompt_tokens: 10, completion_tokens: 5, cost: 0.02 })]),
      maxRetries: 0,
      estimateCost: priceBook,
    });
    const reported = await provider.completeStructured(request);
    expect(reported.costUsd).toBeCloseTo(0.02, 10);
    expect(reported.costSource).toBe('provider');

    // first attempt is invalid JSON (reported), the reprompt carries no usage.cost -> price book for it
    const retried = new OpenRouterProvider('k', {
      fetch: fakeFetch([
        completion('not json', { prompt_tokens: 10, completion_tokens: 5, cost: 0.01 }),
        completion('{"ok":true}', { prompt_tokens: 100, completion_tokens: 400 }),
      ]),
      maxRetries: 0,
      estimateCost: priceBook,
    });
    const mixed = await retried.completeStructured(request);
    expect(mixed.attempts).toBe(2);
    // 0.01 reported + (100 + 400) / 1000 estimated for the second attempt
    expect(mixed.costUsd).toBeCloseTo(0.51, 10);
    expect(mixed.costSource).toBe('estimate');

    // no charge reported and no price book (the CI runner): unknown, no source
    const noBook = new OpenRouterProvider('k', {
      fetch: fakeFetch([completion('{"ok":true}', { prompt_tokens: 10, completion_tokens: 5 })]),
      maxRetries: 0,
    });
    const unknown = await noBook.completeStructured(request);
    expect(unknown.costUsd).toBeNull();
    expect(unknown.costSource).toBeNull();
  });
});
