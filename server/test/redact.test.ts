// Covers:
// - each of the 13 secret types is replaced with [REDACTED:<type>] and the secret is gone
// - several secrets in one text are all redacted and surrounding text is kept
// - redaction is idempotent
// - ordinary code that merely mentions "token" is not redacted
import { describe, it, expect } from 'vitest';
import { redactSecrets, type SecretType } from '../src/platform/redact.js';

// Literals are split so secret scanners (and GitHub push protection) never see a whole key in source.
const A36 = 'abcdefghijklmnopqrstuvwxyz0123456789';
const SAMPLES: Record<SecretType, string> = {
  private_key: '-----BEGIN RSA ' + 'PRIVATE KEY-----\nMIIEowIBAAKCAQEA\n-----END RSA ' + 'PRIVATE KEY-----',
  aws_access_key: 'AK' + 'IA' + 'ABCDEFGHIJKLMNOP',
  github_token: 'gh' + 'p_' + A36,
  slack_token: 'xo' + 'xb-' + '1234567890-abcdefghij',
  npm_token: 'npm' + '_' + A36,
  stripe_key: 'sk_' + 'live_' + 'abcdefghijklmnopqrstuvwx',
  anthropic_key: 'sk-' + 'ant-' + 'api03-abcdefghijklmnopqrstuv',
  openrouter_key: 'sk-' + 'or-' + 'v1-abcdefghijklmnopqrstuv',
  openai_key: 'sk-' + 'proj-' + 'abcdefghijklmnopqrstuv',
  google_api_key: 'AI' + 'za' + 'SyA1234567890abcdefghijklmnopqrstuv',
  jwt: 'ey' + 'JhbGciOi.' + 'ey' + 'JzdWIiOiIxMjM0.' + 'SflKxwRJSMeKKF2QT4',
  db_url: 'postgres://admin:hunter2pass@db.internal:5432/app',
  generic_secret: 'password = "correcthorsebattery"',
};

describe('redactSecrets', () => {
  for (const [type, sample] of Object.entries(SAMPLES) as [SecretType, string][]) {
    it(`replaces a planted ${type}`, () => {
      const out = redactSecrets(`before ${sample} after`);
      // contract: the secret is removed and its type tag is left in its place
      expect(out).toContain(`[REDACTED:${type}]`);
      expect(out).not.toContain(sample);
      // contract: text around the secret is preserved
      expect(out.startsWith('before ')).toBe(true);
      expect(out.endsWith(' after')).toBe(true);
    });
  }

  it('redacts every secret when several appear in one text', () => {
    const text = [SAMPLES.github_token, SAMPLES.aws_access_key, SAMPLES.stripe_key].join('\n');
    const out = redactSecrets(text);
    // contract: no secret survives and each keeps its own label
    expect(out).toBe('[REDACTED:github_token]\n[REDACTED:aws_access_key]\n[REDACTED:stripe_key]');
  });

  it('is idempotent', () => {
    const text = Object.values(SAMPLES).join('\n');
    const once = redactSecrets(text);
    // contract: redacting already redacted text changes nothing
    expect(redactSecrets(once)).toBe(once);
  });

  it('leaves ordinary code and short values alone', () => {
    const code = 'const token = getToken();\nconst password = "short";';
    // contract: code that only mentions a secret word is not a credential
    expect(redactSecrets(code)).toBe(code);
  });
});

/** Generous bound for a linear pass over 300K chars on a loaded machine; the quadratic rules took 37–73 s. */
const LINEAR_BUDGET_MS = 200;

const elapsedMs = (fn: () => void): number => {
  const start = performance.now();
  fn();
  return performance.now() - start;
};

describe('redactSecrets on attacker-sized input', () => {
  // Single lines of 300K chars shaped to make an unbounded `[\w-]*…` or `eyJ[…]{5,}\.` rule backtrack.
  const HOSTILE: Record<string, string> = {
    letters: 'A'.repeat(300_000),
    'letters and underscores': 'a_'.repeat(150_000),
    'keyword-dense': 'secret_'.repeat(300_000 / 7),
    'assignment runs ending in code': ('token=' + 'x'.repeat(400) + '(').repeat(300_000 / 407),
    'jwt prefixes': '-eyJ'.repeat(300_000 / 4),
  };

  for (const [shape, text] of Object.entries(HOSTILE)) {
    it(`redacts a 300K-char line of ${shape} in linear time`, () => {
      // contract: a hostile diff or model output cannot stall the event loop while a trace is stored
      expect(elapsedMs(() => redactSecrets(text))).toBeLessThan(LINEAR_BUDGET_MS);
    });
  }

  it('still redacts known secrets that follow a hostile run', () => {
    const text = `${'A'.repeat(300_000)} ${SAMPLES.github_token} ${SAMPLES.generic_secret} ${SAMPLES.jwt}`;
    const out = redactSecrets(text);
    // contract: prefixed and generic secrets after a long run are still replaced with their tags
    expect(out).toContain('[REDACTED:github_token]');
    expect(out).toContain('password = "[REDACTED:generic_secret]"');
    expect(out).toContain('[REDACTED:jwt]');
    expect(out).not.toContain(SAMPLES.github_token);
    expect(out).not.toContain('correcthorsebattery');
  });

  it('redacts generic secrets anywhere in a multi-line text larger than one scan chunk', () => {
    const filler = Array.from({ length: 4_000 }, (_, i) => `const line${i} = compute(${i});`).join('\n');
    const text = `${filler}\napi_key: "zyxwvutsrq987654"\n${filler}\nclient_secret = "mnbvcxzlkjh12345"`;
    const out = redactSecrets(text);
    // contract: chunked scanning never skips a line — both assignments are redacted
    expect(out).toContain('api_key: "[REDACTED:generic_secret]"');
    expect(out).toContain('client_secret = "[REDACTED:generic_secret]"');
    expect(out).not.toContain('zyxwvutsrq987654');
    expect(out).not.toContain('mnbvcxzlkjh12345');
  });

  it('redacts a very long generic value whole', () => {
    const value = 'k'.repeat(5_000);
    const out = redactSecrets(`password=${value}`);
    // contract: no part of a long credential survives
    expect(out).toBe('password=[REDACTED:generic_secret]');
  });
});
