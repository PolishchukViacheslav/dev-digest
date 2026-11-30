/** Constants for AgentCard. */

export interface ChipTone {
  color: string;
  bg: string;
}

/** Model chip colours (design tokens) for a few well-known model ids. Model ids are open-ended, so
 *  this map is partial on purpose: every other model gets MODEL_TONE_FALLBACK. */
export const MODEL_TONE: Partial<Record<string, ChipTone>> = {
  "gpt-4.1": { color: "var(--accent)", bg: "var(--accent-bg)" },
  "gpt-4o": { color: "var(--ok)", bg: "var(--ok-bg)" },
  "gpt-4o-mini": { color: "var(--info)", bg: "var(--info-bg)" },
  o1: { color: "var(--warn)", bg: "var(--warn-bg)" },
};

export const MODEL_TONE_FALLBACK: ChipTone = { color: "var(--text-secondary)", bg: "transparent" };
