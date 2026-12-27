// Covers the cost attribution rule (spec: cost source of a call and of a run):
// - provider when every attempt reported the charge; estimate when any part came from the price book
// - an attempt with neither a reported charge nor a price makes the call cost unknown (never a partial sum)
// - a run is provider only when every call is provider; unknown when any call is unknown
import { describe, it, expect } from 'vitest';
import { callCost, runCost } from '../src/llm/cost.js';

const price = (_model: string, tokensIn: number, tokensOut: number) => (tokensIn + tokensOut) / 1000;

describe('callCost', () => {
  it('provider when every attempt reported the charge', () => {
    const r = callCost(
      [
        { reportedUsd: 0.25, tokensIn: 10, tokensOut: 5 },
        { reportedUsd: 0.5, tokensIn: 10, tokensOut: 5 },
      ],
      'm',
      price, // present but must not be used when everything was reported
    );
    expect(r).toEqual({ costUsd: 0.75, costSource: 'provider' });
  });

  it('estimate when one attempt lacks usage.cost', () => {
    const r = callCost(
      [
        { reportedUsd: 0.25, tokensIn: 10, tokensOut: 5 },
        { reportedUsd: null, tokensIn: 100, tokensOut: 400 },
      ],
      'm',
      price,
    );
    // 0.25 reported + (100 + 400) / 1000 from the price book for the attempt without a charge
    expect(r.costUsd).toBeCloseTo(0.75, 10);
    expect(r.costSource).toBe('estimate');
  });

  it('estimate from the price book only', () => {
    const r = callCost([{ reportedUsd: null, tokensIn: 1000, tokensOut: 1000 }], 'm', price);
    expect(r).toEqual({ costUsd: 2, costSource: 'estimate' });
  });

  it('unknown cost and no source when an attempt has no price', () => {
    // no price book at all
    expect(callCost([{ reportedUsd: null, tokensIn: 1, tokensOut: 1 }], 'm')).toEqual({
      costUsd: null,
      costSource: null,
    });
    // a price book that does not know the model, after a reported attempt: no partial sum
    const unknownModel = () => null;
    expect(
      callCost(
        [
          { reportedUsd: 0.25, tokensIn: 1, tokensOut: 1 },
          { reportedUsd: null, tokensIn: 1, tokensOut: 1 },
        ],
        'm',
        unknownModel,
      ),
    ).toEqual({ costUsd: null, costSource: null });
  });

  it('a reported 0 is a charge (free model), not a missing value', () => {
    expect(callCost([{ reportedUsd: 0, tokensIn: 5, tokensOut: 5 }], 'm')).toEqual({
      costUsd: 0,
      costSource: 'provider',
    });
  });
});

describe('runCost', () => {
  it('sums known calls; provider only when every call is provider', () => {
    expect(
      runCost([
        { costUsd: 0.5, costSource: 'provider' },
        { costUsd: 0.25, costSource: 'provider' },
      ]),
    ).toEqual({ costUsd: 0.75, costSource: 'provider' });
    expect(
      runCost([
        { costUsd: 0.5, costSource: 'provider' },
        { costUsd: 0.25, costSource: 'estimate' },
      ]),
    ).toEqual({ costUsd: 0.75, costSource: 'estimate' });
  });

  it('is unknown with no source when any call is unknown', () => {
    expect(
      runCost([
        { costUsd: 0.5, costSource: 'provider' },
        { costUsd: null, costSource: null },
      ]),
    ).toEqual({ costUsd: null, costSource: null });
  });
});
