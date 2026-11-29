import React from "react";

const TABBABLE = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

/** Elements inside `root` that Tab reaches, in DOM order. */
function tabbables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(TABBABLE)).filter((el) => el.tabIndex >= 0);
}

/**
 * Keyboard and focus behaviour shared by the overlays (Drawer, Modal, command palette, shortcuts help):
 * - while open, focus moves into the panel: the first control of the element marked `data-dialog-body`,
 *   else the first control in the panel (the close button), else the panel itself (give it tabIndex -1);
 * - on close, focus goes back to the element that had it before (usually the trigger);
 * - Escape calls `onClose`; Tab and Shift+Tab cycle inside the panel.
 * Put `ref={panelRef}` and `onKeyDown` on the `role="dialog"` element. Overlays nested in the React
 * tree (a Modal opened from a Drawer) work: the inner one handles the key and stops it there.
 */
export function useDialog({ open = true, onClose }: { open?: boolean; onClose?: () => void }) {
  const panelRef = React.useRef<HTMLDivElement>(null);
  const titleId = React.useId();

  React.useEffect(() => {
    const panel = panelRef.current;
    if (!open || !panel) return;
    const returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const body = panel.querySelector<HTMLElement>("[data-dialog-body]");
    const first = (body && tabbables(body)[0]) ?? tabbables(panel)[0] ?? panel;
    first.focus();
    return () => {
      if (returnTo?.isConnected) returnTo.focus();
    };
  }, [open]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    // A control inside already used the key (e.g. Escape closing a select's list).
    if (e.defaultPrevented) return;
    if (e.key === "Escape" && onClose) {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== "Tab") return;
    const panel = panelRef.current;
    if (!panel) return;
    // The innermost dialog owns Tab, so an outer one doesn't wrap focus out of it.
    e.stopPropagation();
    const items = tabbables(panel);
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) {
      e.preventDefault();
      return;
    }
    const active = document.activeElement;
    if (e.shiftKey && (active === first || active === panel)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return { panelRef, titleId, onKeyDown };
}
