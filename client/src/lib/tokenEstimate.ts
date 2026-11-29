/** Rough token count of prompt text, for UI hints only (no tokenizer on the client). */

/** The usual rule of thumb for English prose and code: about 4 characters per token. */
const CHARS_PER_TOKEN = 4;

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}
