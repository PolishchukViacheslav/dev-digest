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
 * placeholder; the DB-URL rule consumes the whole URL). Exception: an assignment cut
 * by a hard chunk boundary (see GENERIC_SCAN_CHUNK_CHARS) in a single line longer than
 * one chunk.
 *
 * Linear time: the input is attacker-controlled (diff text in prompt blocks, model output),
 * and the server has one event loop. Every rule either starts at a literal prefix and can
 * only scan one disjoint run per attempt, or has bounded quantifiers; no rule may start with
 * an unbounded `[\w-]*` or rescan the same run from every position.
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

/**
 * A generic value at least this long is redacted whole, whatever follows it. Shorter values must
 * end at a boundary (so `token = getToken();` stays); the cap bounds that backtracking per attempt.
 */
export const GENERIC_SECRET_LONG_VALUE = 512;

/** Longest key suffix after the keyword (`_ACCESS_KEY`, `-v2`) and most spaces around `:`/`=`. */
const KEY_SUFFIX_MAX = 64;
const SEPARATOR_SPACES_MAX = 32;

/**
 * The generic rule (the only one without a literal prefix) runs on slices of at most this many
 * characters, cut after the last newline of the slice. A single line longer than this is cut hard,
 * so an assignment straddling that cut is redacted only up to the cut. Prefixed rules always run on
 * the whole text (a PEM block or token is never split).
 */
export const GENERIC_SCAN_CHUNK_CHARS = 65_536;

/** Characters a generic value may contain, and what may follow a value shorter than GENERIC_SECRET_LONG_VALUE. */
const VALUE_CHAR = `[^\\s"'\`,;(){}\\[\\]<>]`;
const VALUE_END = `(?=$|[\\s"'\`,;)\\]}>])`;

// The prefixed shapes. Order matters: they all run before the generic assignment (GENERIC_RULE,
// below) so a GitHub token in `token = ghp_…` is labelled github_token, not generic_secret.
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
    // Starts only where a base64url run starts (not after `-`/`_`/alnum): with `\b`, every `-eyJ` of
    // one long run started a scan to the run's end, which is quadratic.
    pattern: /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{5,}\.eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}/g,
  },
];

/**
 * key (secret|token|password|api_key, with an optional suffix such as `access_token` or
 * `SECRET_ACCESS_KEY`), `:` or `=`, then a value of >= 8 chars that is not already a placeholder.
 * Only the value is replaced; the key stays readable (a prefix such as `client_` is simply left in
 * place, so the match starts at the keyword — never with an unbounded `[\w-]*`).
 * A value shorter than GENERIC_SECRET_LONG_VALUE stops at code punctuation and must end at a
 * boundary, so a call such as `token = getToken();` (code, not a credential) is left alone.
 */
const GENERIC_RULE = {
  type: 'generic_secret',
  pattern: new RegExp(
    `((?:secret|token|passw(?:or)?d|api[_-]?key)[\\w-]{0,${KEY_SUFFIX_MAX}}["']?` +
      `\\s{0,${SEPARATOR_SPACES_MAX}}[:=]\\s{0,${SEPARATOR_SPACES_MAX}}["']?)` +
      `(?!\\[REDACTED:)` +
      `(${VALUE_CHAR}{${GENERIC_SECRET_LONG_VALUE}}${VALUE_CHAR}*` +
      `|${VALUE_CHAR}{${GENERIC_SECRET_MIN_LENGTH},${GENERIC_SECRET_LONG_VALUE - 1}}${VALUE_END})`,
    'gi',
  ),
  replace: (_m: string, key: string) => `${key}${tag('generic_secret')}`,
} as const satisfies Rule;

/** The generic rule over slices of at most GENERIC_SCAN_CHUNK_CHARS, cut after a newline when the slice has one. */
function redactGeneric(text: string): string {
  if (text.length <= GENERIC_SCAN_CHUNK_CHARS) return text.replace(GENERIC_RULE.pattern, GENERIC_RULE.replace);
  let out = '';
  for (let start = 0; start < text.length; ) {
    let slice = text.slice(start, start + GENERIC_SCAN_CHUNK_CHARS);
    if (start + slice.length < text.length) {
      const newline = slice.lastIndexOf('\n');
      if (newline >= 0) slice = slice.slice(0, newline + 1);
    }
    out += slice.replace(GENERIC_RULE.pattern, GENERIC_RULE.replace);
    start += slice.length;
  }
  return out;
}

/**
 * Replace every detected secret in `text` with `[REDACTED:<type>]`. Idempotent; linear in the
 * text length. The prefixed shapes go first (a GitHub token in `token = ghp_…` is labelled
 * github_token, not generic_secret).
 */
export function redactSecrets(text: string): string {
  let out = text;
  for (const rule of RULES) {
    out = out.replace(rule.pattern, rule.replace ?? (() => tag(rule.type)));
  }
  return redactGeneric(out);
}
