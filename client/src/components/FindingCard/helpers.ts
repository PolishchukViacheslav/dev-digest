import type { FindingRecord } from "@devdigest/shared";

/** Format a finding's line range ("11" when single-line, else "11-15"). */
export function lineLabel(f: Pick<FindingRecord, "start_line" | "end_line">): string {
  return f.start_line === f.end_line ? `${f.start_line}` : `${f.start_line}-${f.end_line}`;
}

/** What the team decided about a finding; null while it is untriaged. A later decision wins when both are set. */
export function findingDecision(
  f: Pick<FindingRecord, "accepted_at" | "dismissed_at">,
): "accepted" | "dismissed" | null {
  if (f.dismissed_at && (!f.accepted_at || f.dismissed_at >= f.accepted_at)) return "dismissed";
  if (f.accepted_at) return "accepted";
  return null;
}

/** Kind a learned entry starts with: a dismissal tells the agent what not to repeat (a learning), an acceptance is a convention. */
export function defaultLearnKind(decision: "accepted" | "dismissed"): "learning" | "convention" {
  return decision === "dismissed" ? "learning" : "convention";
}

/** Percent typed in the dialog → 0..1 for the API; null when it is not a number from 0 to 100. */
export function confidenceFromPercent(text: string): number | null {
  if (text.trim() === "") return null;
  const pct = Number(text);
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) return null;
  return pct / 100;
}
