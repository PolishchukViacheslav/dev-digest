import type { Agent, AgentEstimate } from "@devdigest/shared";
import { PANEL_ESTIMATED_HEIGHT, PANEL_GAP, PANEL_WIDTH, VIEWPORT_MARGIN } from "./constants";

/** Agents a new run may use: disabled agents are not offered. */
export function enabledAgents(agents: Agent[] | undefined): Agent[] {
  return (agents ?? []).filter((a) => a.enabled);
}

/** Estimated seconds of an agent's run (mean of its last finished runs); null without history. */
export function estimateSeconds(estimate: AgentEstimate | undefined): number | null {
  if (!estimate || estimate.sample_runs <= 0 || estimate.avg_duration_ms == null) return null;
  return Math.max(1, Math.round(estimate.avg_duration_ms / 1000));
}

/** Checked agent ids in list order. `unchecked` holds the ids the user switched off: every agent
 *  starts checked, including agents that load later. */
export function checkedIds(agents: Agent[], unchecked: ReadonlySet<string>): string[] {
  return agents.filter((a) => !unchecked.has(a.id)).map((a) => a.id);
}

export function toggleId(set: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(set);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

/** Which label the run button shows for the current selection. */
export type RunButtonLabel =
  | { key: "selectAgent" }
  | { key: "runOne"; name: string }
  | { key: "runMulti"; count: number };

export function runButtonLabel(agents: Agent[], unchecked: ReadonlySet<string>): RunButtonLabel {
  const checked = agents.filter((a) => !unchecked.has(a.id));
  const [first] = checked;
  if (!first) return { key: "selectAgent" };
  if (checked.length === 1) return { key: "runOne", name: first.name };
  return { key: "runMulti", count: checked.length };
}

/** Fixed position of the panel: right edge on the trigger's, below it, or above when it won't fit.
 *  Fixed (not absolute) so a table card with `overflow: hidden` cannot clip it. */
export interface PanelPosition {
  left: number;
  top?: number;
  bottom?: number;
}

export function panelPosition(
  trigger: { left: number; right: number; top: number; bottom: number },
  viewport: { width: number; height: number },
): PanelPosition {
  const maxLeft = Math.max(VIEWPORT_MARGIN, viewport.width - PANEL_WIDTH - VIEWPORT_MARGIN);
  const left = Math.min(Math.max(trigger.right - PANEL_WIDTH, VIEWPORT_MARGIN), maxLeft);
  const fitsBelow = trigger.bottom + PANEL_GAP + PANEL_ESTIMATED_HEIGHT <= viewport.height;
  if (fitsBelow || trigger.top < PANEL_ESTIMATED_HEIGHT) return { left, top: trigger.bottom + PANEL_GAP };
  return { left, bottom: viewport.height - trigger.top + PANEL_GAP };
}
