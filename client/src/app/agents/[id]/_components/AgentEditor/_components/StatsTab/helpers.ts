import type { AgentStats } from "@devdigest/shared";
import type { DonutSegment } from "@devdigest/ui";
import { CATEGORY_COLOR, paletteColor } from "@/lib/agentStats";
import { NO_VALUE } from "@/lib/format";
import { TRACE_PARAM } from "@/lib/traceLink";

type RunRow = AgentStats["run_history"][number];

const pad2 = (n: number) => String(n).padStart(2, "0");

/** Local "YYYY-MM-DD HH:mm" (design §9 Run history); an unparsable value is shown as is. */
export function formatRunStamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** Total tokens of a run: exact under 1000 (`512`), otherwise `16.2K`; unknown → `—`. */
export function formatTokenTotal(tokens: number | null): string {
  if (tokens == null) return NO_VALUE;
  return tokens < 1000 ? String(tokens) : `${(tokens / 1000).toFixed(1)}K`;
}

/**
 * Where "View trace" goes: the PR page with `?trace=<runId>`, whose drawer loads any run's trace
 * (local or CI). Null when the run has no PR or its repository is not imported in the studio.
 */
export function runTraceHref(run: RunRow, repoIdByName: ReadonlyMap<string, string>): string | null {
  const repoId = run.repo ? repoIdByName.get(run.repo) : undefined;
  if (!repoId || run.pr_number == null) return null;
  const query = new URLSearchParams({ [TRACE_PARAM]: run.run_id });
  return `/repos/${repoId}/pulls/${run.pr_number}?${query.toString()}`;
}

/** "Findings by category" donut slices, coloured per category (design §9), largest first as served. */
export function categorySegments(rows: AgentStats["findings_by_category"]): DonutSegment[] {
  let extra = 0;
  return rows
    .filter((r) => r.count > 0)
    .map((r) => ({
      label: r.category,
      value: r.count,
      color: CATEGORY_COLOR[r.category] ?? paletteColor(extra++),
    }));
}
