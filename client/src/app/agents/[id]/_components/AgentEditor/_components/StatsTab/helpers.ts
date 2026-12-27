import type { AgentStats, SeverityBucket, StatsWindow } from "@devdigest/shared";
import type { DonutSegment } from "@devdigest/ui";
import { CATEGORY_COLOR, paletteColor } from "@/lib/agentStats";
import { NO_VALUE } from "@/lib/format";
import { formatUtcDay } from "@/lib/statsWindow";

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

/** Findings of a category below which the donut is marked "small sample" (E20). */
export const CATEGORY_SMALL_SAMPLE = 5;

/** Total findings over the categories. */
export function categoryTotal(rows: AgentStats["findings_by_category"]): number {
  return rows.reduce((sum, r) => sum + r.count, 0);
}

/** "Findings by category" donut slices, coloured per category (design §9), in the order served.
 *  Categories without a finding stay in the legend with 0. */
export function categorySegments(rows: AgentStats["findings_by_category"]): DonutSegment[] {
  let extra = 0;
  return rows.map((r) => ({
    label: r.category,
    value: r.count,
    color: CATEGORY_COLOR[r.category] ?? paletteColor(extra++),
  }));
}

/** Whole percent of a part (0 when the whole is 0). */
export function percentOf(part: number, whole: number): number {
  return whole === 0 ? 0 : Math.round((part / whole) * 100);
}

const UNIT_LETTER = { hour: "h", day: "d", week: "w" } as const satisfies Record<
  StatsWindow["series_unit"],
  string
>;

/** Label of the n-th (0-based) part of the window: h1…h6 / d1…d6 / w1…w6. */
export function bucketLabel(unit: StatsWindow["series_unit"], index: number): string {
  return `${UNIT_LETTER[unit]}${index + 1}`;
}

export function bucketTotal(b: SeverityBucket): number {
  return b.CRITICAL + b.WARNING + b.SUGGESTION;
}

/** The time span of a part: "14:00–16:00 UTC" for hours, "Dec 1 – Dec 4" for days and weeks
 *  (`end` is exclusive, so the last day shown is the one before it). */
export function bucketRange(b: SeverityBucket, unit: StatsWindow["series_unit"]): string {
  if (unit === "hour") {
    const hhmm = (iso: string) => iso.slice(11, 16);
    return `${formatUtcDay(b.start)} ${hhmm(b.start)}–${hhmm(b.end)} UTC`;
  }
  const lastMs = new Date(b.end).getTime() - 1;
  const last = Number.isNaN(lastMs) ? b.end : new Date(lastMs).toISOString();
  const from = formatUtcDay(b.start);
  const to = formatUtcDay(last);
  return from === to ? from : `${from} – ${to}`;
}
