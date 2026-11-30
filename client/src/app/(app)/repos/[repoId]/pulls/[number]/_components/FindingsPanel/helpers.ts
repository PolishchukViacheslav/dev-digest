import { isTextInput } from "@/lib/keyboard";
import { type ActionKey, KEY_TO_ACTION } from "./constants";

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

/** Whether a key is one of the finding-action shortcuts (a/d). */
export function isActionKey(key: string): key is ActionKey {
  return Object.hasOwn(KEY_TO_ACTION, key);
}
