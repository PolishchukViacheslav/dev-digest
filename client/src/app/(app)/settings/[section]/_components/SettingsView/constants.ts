import type { SETTINGS_SECTIONS } from "@devdigest/ui";

/** A settings section key (the `/settings/:section` segment). */
export type SectionKey = (typeof SETTINGS_SECTIONS)[number]["key"];
