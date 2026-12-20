import type { CuratorProposal, MemoryEntry, MemoryKind, MemoryScope, MemorySource } from "@devdigest/shared";
import type { MemoryFilters } from "@/lib/queries/memoryQueries";
import {
  ALL_KINDS,
  ALL_SCOPES,
  CONFIDENCE_MAX_PCT,
  NONE_PARAM_VALUE,
  PARAM,
  REASON_ORDER,
  WIDE_SCOPES,
} from "./constants";

type ParamReader = { get(name: string): string | null };

const csv = (raw: string | null): string[] => (raw ? raw.split(",").map((s) => s.trim()).filter(Boolean) : []);

/** The filters in the URL. Unknown values are ignored; a missing list means "all". */
export function parseFilters(params: ParamReader): MemoryFilters {
  return {
    scope: csv(params.get(PARAM.scope)).filter((v): v is MemoryScope => (ALL_SCOPES as string[]).includes(v)),
    kind: csv(params.get(PARAM.kind)).filter((v): v is MemoryKind => (ALL_KINDS as string[]).includes(v)),
    noScope: params.get(PARAM.scope) === NONE_PARAM_VALUE,
    noKind: params.get(PARAM.kind) === NONE_PARAM_VALUE,
    includeStale: params.get(PARAM.stale) === "1",
    includeArchived: params.get(PARAM.archived) === "1",
    q: params.get(PARAM.q) ?? "",
  };
}

/** What the checkboxes show: an empty filter list means every value is ticked, unless none is. */
export function effectiveSelection<T extends string>(selected: T[], all: T[], none = false): T[] {
  if (none) return [];
  return selected.length > 0 ? selected : all;
}

/**
 * The filter after ticking or unticking one value. All ticked is stored as the empty list (no
 * restriction); none ticked is stored as `none: true`, because the empty list already means all.
 */
export function toggleValue<T extends string>(
  selected: T[],
  all: T[],
  value: T,
  on: boolean,
  none = false,
): { values: T[]; none: boolean } {
  const current = effectiveSelection(selected, all, none);
  const next = all.filter((v) => (v === value ? on : current.includes(v)));
  if (next.length === all.length) return { values: [], none: false };
  return { values: next, none: next.length === 0 };
}

/** A copy of the URL parameters with `filters` written to them (defaults are left out of the URL). */
export function withFilters(current: URLSearchParams, f: MemoryFilters): URLSearchParams {
  const next = new URLSearchParams(current.toString());
  const set = (key: string, value: string | null) => (value ? next.set(key, value) : next.delete(key));
  set(PARAM.scope, f.noScope ? NONE_PARAM_VALUE : f.scope.length > 0 ? f.scope.join(",") : null);
  set(PARAM.kind, f.noKind ? NONE_PARAM_VALUE : f.kind.length > 0 ? f.kind.join(",") : null);
  set(PARAM.stale, f.includeStale ? "1" : null);
  set(PARAM.archived, f.includeArchived ? "1" : null);
  set(PARAM.q, f.q.trim() ? f.q : null);
  return next;
}

export const isWideScope = (scope: MemoryScope): boolean => WIDE_SCOPES.includes(scope);

export const confidencePct = (confidence: number): number => Math.round(confidence * 100);

/** Percent typed by the user → confidence 0..1; null when it is not a number in range. */
export function pctToConfidence(raw: string): number | null {
  if (raw.trim() === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > CONFIDENCE_MAX_PCT) return null;
  return n / CONFIDENCE_MAX_PCT;
}

/** "Dec 3, 2026" style date; null / invalid → null. */
export function formatShortDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

/** "2026-05-20" (UTC date) of a last-used timestamp; null when never used or not a date. */
export function usedDate(lastUsedAt: string | null): string | null {
  if (!lastUsedAt) return null;
  const d = new Date(lastUsedAt);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

/** A piece of entry text: plain, **bold** or `inline code`. */
export type InlinePart = { kind: "text" | "bold" | "code"; text: string };

/** Splits `**bold**` and `` `code` `` out of plain entry text (no other markdown); anything else stays text. */
export function parseInline(text: string): InlinePart[] {
  const parts: InlinePart[] = [];
  const re = /\*\*([^*]+)\*\*|`([^`]+)`/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    const at = m.index ?? 0;
    if (at > last) parts.push({ kind: "text", text: text.slice(last, at) });
    parts.push(m[1] != null ? { kind: "bold", text: m[1] } : { kind: "code", text: m[2] ?? "" });
    last = at + m[0].length;
  }
  if (last < text.length) parts.push({ kind: "text", text: text.slice(last) });
  return parts;
}

/** Distinct PR numbers of an entry's sources, in order. */
export function sourcePrs(entry: Pick<MemoryEntry, "sources">): number[] {
  const out: number[] = [];
  for (const s of entry.sources) if (s.pr != null && !out.includes(s.pr)) out.push(s.pr);
  return out;
}

/** The report's proposals grouped by reason, in display order; empty groups are left out. */
export function groupProposals(
  proposals: CuratorProposal[],
): { reason: CuratorProposal["reason"]; items: CuratorProposal[] }[] {
  return REASON_ORDER.map((reason) => ({ reason, items: proposals.filter((p) => p.reason === reason) })).filter(
    (g) => g.items.length > 0,
  );
}

/** Whether every selected conflict has the side to archive chosen. */
export function conflictsResolved(
  proposals: CuratorProposal[],
  selected: ReadonlySet<string>,
  sides: Readonly<Record<string, string>>,
): boolean {
  return proposals.every((p) => !selected.has(p.id) || p.reason !== "conflict" || !!sides[p.id]);
}

/** Entry ids to archive for the selected conflicts (the `archive_ids` of the apply request). */
export function archiveIdsFor(
  proposals: CuratorProposal[],
  selected: ReadonlySet<string>,
  sides: Readonly<Record<string, string>>,
): string[] {
  const out: string[] = [];
  for (const p of proposals) {
    const side = sides[p.id];
    if (selected.has(p.id) && p.reason === "conflict" && side) out.push(side);
  }
  return out;
}

/** One chip per distinct PR and decision among a proposal's sources (the provenance of every entry involved). */
export function provenanceChips(
  sources: MemorySource[],
): { key: string; pr: number; decision: "accepted" | "dismissed" | null }[] {
  const seen = new Map<string, { key: string; pr: number; decision: "accepted" | "dismissed" | null }>();
  for (const src of sources) {
    if (src.pr == null) continue;
    const decision = src.decision ?? null;
    const key = `${src.pr}:${decision ?? ""}`;
    if (!seen.has(key)) seen.set(key, { key, pr: src.pr, decision });
  }
  return [...seen.values()];
}
