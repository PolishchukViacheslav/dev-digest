import type { FindingRecord, Severity } from "@devdigest/shared";
import { isTextInput } from "@/components/app-shell/helpers";
import { LOW_CONFIDENCE_THRESHOLD, SEVERITY_LEVELS, SEVERITY_ORDER } from "./constants";

export type SeverityCounts = Record<Severity, number>;

/** Drop low-confidence findings when `hideLow` is on; otherwise return the list as is. */
export function confidentFindings(findings: FindingRecord[], hideLow: boolean): FindingRecord[] {
  return hideLow ? findings.filter((f) => f.confidence >= LOW_CONFIDENCE_THRESHOLD) : findings;
}

/** Number of findings per severity level; every level is present (0 when absent). */
export function countBySeverity(findings: FindingRecord[]): SeverityCounts {
  const counts = Object.fromEntries(SEVERITY_LEVELS.map((sev) => [sev, 0])) as SeverityCounts;
  for (const f of findings) {
    if (f.severity in counts) counts[f.severity] += 1;
  }
  return counts;
}

/** Optionally drop low-confidence findings, keep only one severity, and sort by severity. */
export function visibleFindings(
  findings: FindingRecord[],
  hideLow: boolean,
  severity: Severity | null = null,
): FindingRecord[] {
  let shown = confidentFindings(findings, hideLow);
  if (severity) shown = shown.filter((f) => f.severity === severity);
  return [...shown].sort(
    (a, b) => (SEVERITY_ORDER[a.severity] ?? 9) - (SEVERITY_ORDER[b.severity] ?? 9),
  );
}

type ShortcutKeyEvent = Pick<KeyboardEvent, "metaKey" | "ctrlKey" | "altKey" | "defaultPrevented" | "target">;

/**
 * Whether the finding shortcuts (j/k/a/d) must leave a key press alone: a modifier is held
 * (Cmd+A is "select all", not "accept"), another handler already used the key (the global
 * `g` chord marks its second key handled), the user is typing, or a dialog/overlay is open.
 */
export function shouldIgnoreShortcut(e: ShortcutKeyEvent): boolean {
  return (
    e.metaKey ||
    e.ctrlKey ||
    e.altKey ||
    e.defaultPrevented ||
    isTextInput(e.target) ||
    document.querySelector('[role="dialog"], [aria-modal="true"]') !== null
  );
}

/** The rendered card of a finding inside a panel (cards carry `data-finding-id`). */
export function findCardElement(panel: HTMLElement | null, findingId: string): HTMLElement | undefined {
  if (!panel) return undefined;
  return Array.from(panel.querySelectorAll<HTMLElement>("[data-finding-id]")).find(
    (el) => el.getAttribute("data-finding-id") === findingId,
  );
}

/** The id of the finding card an event happened in, if any. */
export function findingIdOf(target: EventTarget | null): string | null {
  if (!(target instanceof Element)) return null;
  return target.closest("[data-finding-id]")?.getAttribute("data-finding-id") ?? null;
}
