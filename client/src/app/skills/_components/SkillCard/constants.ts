import type { IconName } from "@devdigest/ui";
import type { SkillSource } from "@devdigest/shared";

/** Icon next to each source label. */
export const SOURCE_ICON = {
  manual: "Edit",
  imported_url: "Upload",
  extracted: "ListChecks",
  community: "Users",
} satisfies Record<SkillSource, IconName>;

/** Sources whose body came from outside the workspace: flagged until someone vets and enables them. */
export const UNTRUSTED_SOURCES: ReadonlySet<SkillSource> = new Set<SkillSource>([
  "imported_url",
  "community",
]);
