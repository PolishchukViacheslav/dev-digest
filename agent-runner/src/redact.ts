/**
 * Secret scrubbing for everything the runner writes or reports (CI-AC16): the
 * result artifact is uploaded as a downloadable workflow artifact and then
 * ingested by the studio, so a key echoed back in an error message (a provider
 * or GitHub error body, a stack trace) must not survive into it.
 */

/** Replacement text; shorter than any secret we redact, so redaction never lengthens a string. */
export const REDACTED = '***';

/**
 * Secrets shorter than this are not redacted: replacing a very short value
 * would corrupt unrelated text (SHAs, ids) and such values are not real keys.
 */
export const MIN_SECRET_LENGTH = 8;

function usableSecrets(secrets: readonly (string | undefined)[]): string[] {
  const out = new Set<string>();
  for (const s of secrets) {
    const v = s?.trim();
    if (v && v.length >= MIN_SECRET_LENGTH) out.add(v);
  }
  // Longest first, so a secret that contains another is removed whole.
  return [...out].sort((a, b) => b.length - a.length);
}

/** Replace every occurrence of each secret in one string. */
export function redactText(text: string, secrets: readonly (string | undefined)[]): string {
  let out = text;
  for (const secret of usableSecrets(secrets)) out = out.split(secret).join(REDACTED);
  return out;
}

/** Deep copy of `value` with every secret removed from every string (object keys included). */
export function redactSecrets<T>(value: T, secrets: readonly (string | undefined)[]): T {
  const list = usableSecrets(secrets);
  if (list.length === 0) return value;
  const scrub = (s: string) => list.reduce((acc, secret) => acc.split(secret).join(REDACTED), s);
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return scrub(v);
    if (Array.isArray(v)) return v.map(walk);
    if (v !== null && typeof v === 'object') {
      return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, val]) => [scrub(k), walk(val)]));
    }
    return v;
  };
  return walk(value) as T;
}
