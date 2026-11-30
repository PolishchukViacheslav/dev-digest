import { CiFailOn, ReviewStrategy } from "@devdigest/shared";

/** Selectable review strategies (labels are i18n'd in the component). */
export const STRATEGY_VALUES = ReviewStrategy.options;

/** CI gate policy options — when a CI review blocks/fails (labels i18n'd). */
export const CI_FAIL_ON_VALUES = CiFailOn.options;

/** Output-schema options (only one supported in MVP). */
export const OUTPUT_SCHEMA_VALUE = "Standard findings JSON";
