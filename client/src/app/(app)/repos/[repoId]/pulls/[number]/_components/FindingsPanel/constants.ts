import type { FindingActionKind } from "@devdigest/shared";

/** Keyboard shortcut → finding action. */
export const KEY_TO_ACTION = {
  a: "accept",
  d: "dismiss",
} as const satisfies Record<string, FindingActionKind>;

export type ActionKey = keyof typeof KEY_TO_ACTION;
