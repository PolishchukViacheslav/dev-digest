import type { AgentColumn } from "@devdigest/shared";

/** Status → colour token. */
export const STATUS_COLOR = {
  running: "var(--accent)",
  done: "var(--ok)",
  failed: "var(--crit)",
  cancelled: "var(--text-muted)",
} as const satisfies Record<AgentColumn["status"], string>;
