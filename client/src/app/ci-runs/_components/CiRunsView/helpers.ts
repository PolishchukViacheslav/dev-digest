import type { Agent } from "@devdigest/shared";
import type { CiRunsFilter } from "@/lib/queries/ciQueries";
import { DEFAULT_PERIOD, RUN_PERIODS, RUN_SOURCES, RUN_STATUSES, type RunPeriod } from "./constants";

/** The URL's read-only view of search params (Next's ReadonlyURLSearchParams or a URLSearchParams). */
type SearchLike = { get(name: string): string | null };

const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const oneOf = <T extends string | number>(values: readonly T[], raw: unknown): T | undefined =>
  values.find((v) => String(v) === raw);

/**
 * The CI Runs filters from the URL. Values the API would refuse (a period other than 7/30/90, an
 * agent that is not a uuid, a repo that is not owner/name, an unknown status or source) are dropped,
 * so a hand-edited link shows the runs instead of an error.
 */
export function parseRunsFilter(search: SearchLike | null): CiRunsFilter & { days: RunPeriod } {
  const repo = search?.get("repo") ?? undefined;
  const agent = search?.get("agent") ?? undefined;
  return {
    days: oneOf(RUN_PERIODS, search?.get("days")) ?? DEFAULT_PERIOD,
    agent: agent && UUID_RE.test(agent) ? agent : undefined,
    repo: repo && REPO_RE.test(repo) ? repo : undefined,
    status: oneOf(RUN_STATUSES, search?.get("status")),
    source: oneOf(RUN_SOURCES, search?.get("source")),
  };
}

/** The filters as a query string for the page URL (`?days=30&repo=a%2Fb`), defaults left out. */
export function runsFilterSearch(filter: CiRunsFilter): string {
  const params = new URLSearchParams();
  if (filter.days && filter.days !== DEFAULT_PERIOD) params.set("days", String(filter.days));
  if (filter.agent) params.set("agent", filter.agent);
  if (filter.repo) params.set("repo", filter.repo);
  if (filter.status) params.set("status", filter.status);
  if (filter.source) params.set("source", filter.source);
  const query = params.toString();
  return query ? `?${query}` : "";
}

/** True when any filter differs from its default. */
export function isFiltered(filter: CiRunsFilter): boolean {
  return runsFilterSearch(filter) !== "";
}

/** "Set up CI for an agent": the CI tab of the first enabled agent, else the Agents list (CI-AC25). */
export function setupCiHref(agents: readonly Pick<Agent, "id" | "enabled">[] | undefined): string {
  const first = agents?.find((a) => a.enabled);
  return first ? `/agents/${encodeURIComponent(first.id)}?tab=ci` : "/agents";
}

/** Repositories offered by the repo filter: the imported ones, those seen in the runs and the
 *  selected one, sorted and without duplicates. */
export function repoOptions(
  imported: readonly string[],
  seen: readonly string[],
  selected?: string,
): string[] {
  const all = new Set([...imported, ...seen, ...(selected ? [selected] : [])]);
  return [...all].sort((a, b) => a.localeCompare(b));
}
