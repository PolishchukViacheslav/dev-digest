import React from "react";
import { useTranslations } from "next-intl";
import type { Severity } from "@devdigest/shared";

/** How many findings of one severity (the levels to show; zero counts are left out by the caller). */
export interface SeverityCount {
  sev: Severity;
  count: number;
}

/** Returns `label(levels)`: the counts in words ("1 Critical, 2 Warning"), the spoken label of a
 *  SeverityCountIcons trigger. */
export function useSeverityCountsLabel(): (levels: SeverityCount[]) => string {
  const t = useTranslations("prReview");
  return React.useCallback(
    (levels) =>
      levels
        .map(({ sev, count }) =>
          t("panel.severityFilter.count", { count, label: t(`panel.severityFilter.levels.${sev}`) }),
        )
        .join(", "),
    [t],
  );
}
