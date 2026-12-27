/* StatsEmptyWindow — agents exist but no run falls in the window: names the window and offers one
   action, a longer range ("Show 90 days"), or the custom form once 90 days or more are already shown.
   When there is no run anywhere (`neverRan`) a longer period cannot help: it says so and offers nothing. */
"use client";

import { useTranslations } from "next-intl";
import type { StatsWindow } from "@devdigest/shared";
import { EmptyState } from "@devdigest/ui";
import { useWindowText } from "../StatsWindowCaption/useWindowText";

export interface StatsEmptyWindowProps {
  window: StatsWindow;
  onShow90: () => void;
  onCustomRange: () => void;
  /** No run exists at all (the response has no `data_since`): of one agent, or of every agent. */
  neverRan?: "agent" | "all";
}

export function StatsEmptyWindow({ window, onShow90, onCustomRange, neverRan }: StatsEmptyWindowProps) {
  const t = useTranslations("agentPerformance.empty");
  const { captionText } = useWindowText();
  if (neverRan) {
    return <EmptyState icon="Activity" title={t(neverRan === "agent" ? "neverRanAgent" : "neverRanAll")} />;
  }
  const longAlready = window.days >= 90;
  return (
    <EmptyState
      icon="Activity"
      title={t("noRunsTitle", { caption: captionText(window) })}
      body={t("noRunsBody")}
      cta={longAlready ? t("customRange") : t("show90")}
      onCta={longAlready ? onCustomRange : onShow90}
    />
  );
}
