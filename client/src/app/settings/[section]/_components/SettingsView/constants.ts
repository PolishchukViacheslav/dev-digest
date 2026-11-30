import type { SETTINGS_SECTIONS } from "@devdigest/ui";

type SectionKey = (typeof SETTINGS_SECTIONS)[number]["key"];

/** Section keys that have a bespoke implemented panel. */
export const SECTION_API_KEYS = "api-keys" satisfies SectionKey;
export const SECTION_MODELS = "models" satisfies SectionKey;

/** Section shown when the route has none (the same one SETTINGS_ITEM.href opens). */
export const DEFAULT_SECTION = SECTION_API_KEYS;
