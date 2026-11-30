import { type ChipTone, MODEL_TONE, MODEL_TONE_FALLBACK } from "./constants";

/** The chip colours for an agent's model (unknown models get the neutral tone). */
export function modelTone(model: string): ChipTone {
  return MODEL_TONE[model] ?? MODEL_TONE_FALLBACK;
}
