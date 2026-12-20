/**
 * Secret redaction for stored and streamed artifacts (MAR-AC24): prompt blocks,
 * raw model output, log lines and memory content. Pure — no I/O, no framework.
 *
 * Each detected secret is replaced with `[REDACTED:<type>]`. The text that is SENT to
 * the model is never passed through here; only what is stored or streamed.
 *
 * This is pattern redaction of well-known credential shapes, not prompt-injection
 * filtering. Finding title, rationale and evidence are deliberately not redacted
 * (accepted risk, DEC17).
 *
 * Idempotent: `redactSecrets(redactSecrets(x)) === redactSecrets(x)`. No placeholder
 * matches any pattern below (the generic rule skips values that start with a
 * placeholder; the DB-URL rule consumes the whole URL).
 */

export type SecretType =
  | 'private_key'
  | 'aws_access_key'
  | 'github_token'
  | 'slack_token'
  | 'npm_token'
  | 'stripe_key'
  | 'anthropic_key'
  | 'openrouter_key'
  | 'openai_key'
  | 'google_api_key'
  | 'jwt'
  | 'db_url'
  | 'generic_secret';

interface Rule {
  type: SecretType;
  pattern: RegExp;
  /** Replacement; defaults to the whole match → `[REDACTED:<type>]`. */
  replace?: (match: string, ...groups: string[]) => string;
}

const tag = (type: SecretType) => `[REDACTED:${type}]`;

/** Minimum length of a value in a generic `secret|token|password|api_key` assignment. */
export const GENERIC_SECRET_MIN_LENGTH = 8;

// Order matters: specific shapes first, the generic assignment last (so a GitHub
// token in `token = ghp_…` is labelled github_token, not generic_secret).
const RULES: readonly Rule[] = [
  {
    type: 'private_key',
    // A whole PEM block; an unterminated block (truncated log) is redacted to its end.
    pattern:
      /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----|$)/g,
  },
  // Credentials in a database URL: the whole URL goes, host included.
  {
    type: 'db_url',
    pattern:
      /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|rediss|amqps?):\/\/[^\s:/@'"<>]+:[^\s/@'"<>]+@[^\s'"<>]+/gi,
  },
  { type: 'aws_access_key', pattern: /\b(?:AKIA|ASIA|AGPA|AIDA|AROA)[0-9A-Z]{16}\b/g },
  { type: 'github_token', pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})\b/g },
  { type: 'slack_token', pattern: /\bxox[abprs]-[0-9A-Za-z-]{10,}/g },
  { type: 'npm_token', pattern: /\bnpm_[A-Za-z0-9]{36}\b/g },
  { type: 'stripe_key', pattern: /\b[sr]k_(?:live|test)_[A-Za-z0-9]{16,}\b/g },
  { type: 'anthropic_key', pattern: /\bsk-ant-[A-Za-z0-9_-]{20,}/g },
  { type: 'openrouter_key', pattern: /\bsk-or-[A-Za-z0-9_-]{20,}/g },
  // After the two prefixed shapes above: `sk-ant-…` and `sk-or-…` are already gone.
  { type: 'openai_key', pattern: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}/g },
  { type: 'google_api_key', pattern: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  {
    type: 'jwt',
    pattern: /\beyJ[A-Za-z0-9_-]{5,}\.eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}/g,
  },
  {
    type: 'generic_secret',
    // key (secret|token|password|api_key, with an optional prefix/suffix such as
    // `client_secret` or `access_token`), `:` or `=`, then a value of >= 8 chars that
    // is not already a placeholder. Only the value is replaced; the key stays readable.
    // The value stops at code punctuation and must end at a boundary, so a call such as
    // `token = getToken();` (code, not a credential) is left alone.
    pattern: new RegExp(
      `([\\w-]*(?:secret|token|passw(?:or)?d|api[_-]?key)[\\w-]*["']?\\s*[:=]\\s*["']?)(?!\\[REDACTED:)([^\\s"'\`,;(){}\\[\\]<>]{${GENERIC_SECRET_MIN_LENGTH},})(?=$|[\\s"'\`,;)\\]}>])`,
      'gi',
    ),
    replace: (_m, key) => `${key}${tag('generic_secret')}`,
  },
];

/** Replace every detected secret in `text` with `[REDACTED:<type>]`. Idempotent. */
export function redactSecrets(text: string): string {
  let out = text;
  for (const rule of RULES) {
    out = out.replace(rule.pattern, rule.replace ?? (() => tag(rule.type)));
  }
  return out;
}
