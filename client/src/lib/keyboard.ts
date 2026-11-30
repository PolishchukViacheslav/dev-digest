/** Keyboard-shortcut helpers shared by the global shortcuts (AppShell) and page shortcuts (findings). */

/** Whether an event target takes typed input (text fields, selects, contenteditable), so single-key shortcuts must leave it alone. */
export function isTextInput(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return (
    el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable
  );
}
