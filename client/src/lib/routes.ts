/* routes.ts — the app's own URLs. Every in-app link and navigation builds its URL here, so a route's
   shape (path, search-param names) lives in one place. Builders reproduce the URLs the e2e flows wait
   for (`/pulls`, `/pulls/482`, `tab=findings`). The shell nav keeps @devdigest/ui NAV + resolveHref. */

/** Search-param names the app reads and writes. */
export const SEARCH_PARAM = {
  /** Active tab of the PR detail page, the Agent Editor and the Skill Editor. */
  tab: "tab",
  /** Run whose trace drawer is open on the PR detail page. */
  trace: "trace",
  /** PR-list status filter. */
  status: "status",
  /** PR-list sort order. */
  sort: "sort",
  /** PR-list text filter. */
  query: "q",
} as const;

type Query = Record<string, string | number | null | undefined>;

/** `path` plus the non-empty query values, in the order given. */
function withQuery(path: string, query: Query = {}): string {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value != null && value !== "") sp.set(key, String(value));
  }
  const qs = sp.toString();
  return qs ? `${path}?${qs}` : path;
}

/** A path segment from an id: ids come from the API or the browser URL, so encode them. */
const seg = (id: string | number) => encodeURIComponent(String(id));

export const routes = {
  home: () => "/",
  onboarding: () => "/onboarding",
  pulls: (repoId: string, query: { status?: string } = {}) =>
    withQuery(`/repos/${seg(repoId)}/pulls`, { [SEARCH_PARAM.status]: query.status }),
  pull: (repoId: string, prNumber: number | string, query: { tab?: string; trace?: string } = {}) =>
    withQuery(`/repos/${seg(repoId)}/pulls/${seg(prNumber)}`, {
      [SEARCH_PARAM.tab]: query.tab,
      [SEARCH_PARAM.trace]: query.trace,
    }),
  conventions: (repoId: string) => `/repos/${seg(repoId)}/conventions`,
  agents: () => "/agents",
  agent: (agentId: string, query: { tab?: string } = {}) =>
    withQuery(`/agents/${seg(agentId)}`, { [SEARCH_PARAM.tab]: query.tab }),
  skills: () => "/skills",
  skill: (skillId: string, query: { tab?: string } = {}) =>
    withQuery(`/skills/${seg(skillId)}`, { [SEARCH_PARAM.tab]: query.tab }),
  settings: (section: string) => `/settings/${seg(section)}`,
};
