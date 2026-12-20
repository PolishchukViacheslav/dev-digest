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
