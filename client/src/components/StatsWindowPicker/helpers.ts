import { PANEL_GAP, PANEL_WIDTH, VIEWPORT_MARGIN } from "./constants";

export interface PanelPosition {
  left: number;
  top: number;
}

/** Fixed position of the panel: right edge on the trigger's, just below it, kept inside the viewport.
 *  Fixed (not absolute) so a card with `overflow: hidden` cannot clip it. */
export function panelPosition(
  trigger: { right: number; bottom: number },
  viewport: { width: number },
): PanelPosition {
  const maxLeft = Math.max(VIEWPORT_MARGIN, viewport.width - PANEL_WIDTH - VIEWPORT_MARGIN);
  const left = Math.min(Math.max(trigger.right - PANEL_WIDTH, VIEWPORT_MARGIN), maxLeft);
  return { left, top: trigger.bottom + PANEL_GAP };
}
