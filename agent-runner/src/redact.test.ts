import { describe, it, expect } from 'vitest';
import { REDACTED, redactSecrets, redactText } from './redact.js';

/**
 * Secret scrubbing (CI-AC16): every string in the artifact loses the secret
 * values; too-short or missing secrets are ignored so unrelated text survives.
 */
describe('redactSecrets', () => {
  const KEY = ['sk', 'or', 'v1', '0123abcd'.repeat(4)].join('-');
  const TOKEN = ['ghs', 'TokenValue0123456789'].join('_');

  it('removes every occurrence from nested strings, array items and keys, without touching other values', () => {
    const input = {
      log: [{ msg: `auth failed for ${KEY}` }, { msg: `twice ${TOKEN} ${TOKEN}` }],
      [`k-${TOKEN}`]: 1,
      n: 42,
      flag: true,
      none: null,
    };
    const out = redactSecrets(input, [KEY, TOKEN]);
    // secrets are gone from values and keys, replaced by the marker
    expect(JSON.stringify(out)).not.toContain(KEY);
    expect(JSON.stringify(out)).not.toContain(TOKEN);
    expect(out.log[1]!.msg).toBe(`twice ${REDACTED} ${REDACTED}`);
    // non-string values are kept as they are
    expect(out).toMatchObject({ n: 42, flag: true, none: null });
  });

  it('ignores missing and too-short secrets so unrelated text is not corrupted', () => {
    // an undefined or empty env var and a 3-char value redact nothing
    expect(redactText('abc sha abc123', [undefined, '', 'abc'])).toBe('abc sha abc123');
  });

  it('never makes a string longer', () => {
    const text = `x${KEY}y`;
    // the marker is shorter than any redacted secret, so length limits keep holding
    expect(redactText(text, [KEY]).length).toBeLessThan(text.length);
  });
});
