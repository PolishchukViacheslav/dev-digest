import type { MemoryKind, MemoryScope } from "@devdigest/shared";
import type { IconName } from "@devdigest/ui";
import type { MemoryFilters } from "@/lib/queries/memoryQueries";

/** Kind pill colour and icon, from the design's table. */
export const KIND_STYLE = {
  decision: { color: "#3b82f6", icon: "GitMerge" },
  convention: { color: "#10b981", icon: "ListChecks" },
  preference: { color: "#f59e0b", icon: "User" },
  fact: { color: "#999999", icon: "Info" },
  learning: { color: "#8b5cf6", icon: "Brain" },
} as const satisfies Record<MemoryKind, { color: string; icon: IconName }>;

export const SCOPE_COLOR = {
  repo: "#3b82f6",
  global: "#f59e0b",
  team: "#8b5cf6",
} as const satisfies Record<MemoryScope, string>;

/** Display order of the checkbox groups. */
export const ALL_SCOPES: MemoryScope[] = ["repo", "global", "team"];
export const ALL_KINDS: MemoryKind[] = ["decision", "convention", "preference", "fact", "learning"];

/** Scopes that apply to every repository of the workspace: saving one needs an explicit confirmation. */
export const WIDE_SCOPES: MemoryScope[] = ["global", "team"];

/** URL parameters of the page. A missing scope / kind parameter means every value is ticked. */
export const PARAM = {
  scope: "scope",
  kind: "kind",
  stale: "stale",
  archived: "archived",
  q: "q",
} as const;

/** The value of the scope / kind URL parameter when every box is unticked. */
export const NONE_PARAM_VALUE = "none";

/** The search box updates the URL (and so the query) after this pause, so one search is one request. */
export const SEARCH_DEBOUNCE_MS = 300;

/** The curator's report names entries by id; this unfiltered read resolves them (stale ones included). */
export const CURATOR_LOOKUP_FILTERS: MemoryFilters = {
  scope: [],
  kind: [],
  noScope: false,
  noKind: false,
  includeStale: true,
  includeArchived: false,
  q: "",
};

export const CONFIDENCE_MAX_PCT = 100;

/** Order of the report groups. */
export const REASON_ORDER = ["duplicate", "conflict", "stale"] as const;

/** Server error codes the page shows in its own words. */
export const ERROR_CODE = {
  wideScopeUnconfirmed: "wide_scope_unconfirmed",
  memoryChanged: "memory_changed",
} as const;
