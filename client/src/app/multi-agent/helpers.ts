import type { Agent, AgentColumn, MultiAgentRun } from "@devdigest/shared";
import { formatCost, NO_VALUE } from "@/lib/format";
import { AGENT_PALETTE, DEFAULT_VIEW, RESULT_VIEWS, SCORE_FAIR, SCORE_GOOD, type ResultView } from "./constants";

/**
 * Agent ids in a stable order, which gives each agent a stable colour. The agent DTO carries no
 * `created_at`, so the order is by id (the list endpoint has no guaranteed order of its own).
 */
export function agentOrderIds(agents: readonly Pick<Agent, "id">[] | undefined): string[] {
  return (agents ?? []).map((a) => a.id).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Colour variable of a 0-100 score in the Tabs view: ≥70 green, ≥50 amber, else red; no score stays muted. */
export function scoreColor(score: number | null | undefined): string {
  if (score == null) return "var(--text-muted)";
  if (score >= SCORE_GOOD) return "var(--ok)";
  if (score >= SCORE_FAIR) return "var(--warn)";
  return "var(--crit)";
}

/** Colour of an agent: its position in the agent list picks it from the palette; an agent that is no longer listed falls back to its column position. */
export function agentColor(agentId: string, agentOrder: readonly string[], fallbackIndex: number): string {
  const at = agentOrder.indexOf(agentId);
  const index = at >= 0 ? at : fallbackIndex;
  return AGENT_PALETTE[index % AGENT_PALETTE.length] ?? AGENT_PALETTE[0];
}

/** Milliseconds as seconds with one decimal ("8.2"); null stays null. */
export function formatSeconds(ms: number | null | undefined): string | null {
  if (ms == null || !Number.isFinite(ms)) return null;
  return (ms / 1000).toFixed(1);
}

/** The agents whose cost is unknown (still running, failed or unpriced): the ones a "≥" total leaves out. */
export function unknownCostAgents(run: Pick<MultiAgentRun, "columns">): string[] {
  return run.columns.filter((c) => c.cost_usd == null).map((c) => c.agent_name);
}

/** Agents that are no longer running. */
export function finishedCount(columns: readonly Pick<AgentColumn, "status">[]): number {
  return columns.filter((c) => c.status !== "running").length;
}

/** `?view` → a layout; anything else is the default. */
export function parseView(param: string | null): ResultView {
  return RESULT_VIEWS.find((v) => v === param) ?? DEFAULT_VIEW;
}

/** `?agents=a,b` → ids (empty parts dropped). */
export function parseAgentIds(param: string | null): string[] {
  return (param ?? "").split(",").filter((id) => id.length > 0);
}

/** `file:line` or `file:start-end`. */
export function lineRange(file: string, line: number, endLine?: number): string {
  return endLine != null && endLine !== line ? `${file}:${line}-${endLine}` : `${file}:${line}`;
}

/** The query string (with its `?`, or empty) after applying `updates` (null removes a key) to the current one; keeps the rest. */
export function withParams(
  current: URLSearchParams | string,
  updates: Record<string, string | null>,
): string {
  const next = new URLSearchParams(typeof current === "string" ? current : current.toString());
  for (const [key, value] of Object.entries(updates)) {
    if (value == null) next.delete(key);
    else next.set(key, value);
  }
  const text = next.toString();
  return text ? `?${text}` : "";
}

/** "8.2s · $0.00042" for a column; a part that is not known yet reads "—". */
export function durationAndCost(column: Pick<AgentColumn, "duration_ms" | "cost_usd">): string {
  const seconds = formatSeconds(column.duration_ms);
  return `${seconds == null ? NO_VALUE : `${seconds}s`} · ${formatCost(column.cost_usd)}`;
}

/** A multi-agent run's cost: the recorded sum, "—" when none is known, or a lower bound ("≥") naming the agents left out. */
export type TotalCost =
  | { kind: "unknown" }
  | { kind: "exact"; usd: number }
  | { kind: "partial"; usd: number; unknownAgents: string[] };

export function totalCost(
  run: Pick<MultiAgentRun, "total_cost_usd" | "cost_complete" | "columns">,
): TotalCost {
  if (run.total_cost_usd == null) return { kind: "unknown" };
  if (run.cost_complete) return { kind: "exact", usd: run.total_cost_usd };
  return { kind: "partial", usd: run.total_cost_usd, unknownAgents: unknownCostAgents(run) };
}

/** "Nov 22, 14:05" for the Recent runs select; empty for a date that does not parse. */
export function formatRunTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("en", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}
