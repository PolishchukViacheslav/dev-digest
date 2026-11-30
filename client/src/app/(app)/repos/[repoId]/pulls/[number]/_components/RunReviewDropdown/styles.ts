import type { CSSProperties } from "react";

export const s = {
  /** Trigger on a merged/closed PR: dimmed, but still usable. */
  mergedTrigger: { opacity: 0.6 } satisfies CSSProperties,
} as const;
