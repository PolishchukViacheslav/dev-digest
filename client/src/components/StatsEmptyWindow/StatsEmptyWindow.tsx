/* StatsEmptyWindow — agents exist but no run falls in the window: names the window and offers one
   action, a longer range ("Show 90 days"), or the custom form once 90 days or more are already shown. */
"use client";

import { useTranslations } from "next-intl";
import type { StatsWindow } from "@devdigest/shared";
import { EmptyState } from "@devdigest/ui";
import { useWindowText } from "../StatsWindowCaption/useWindowText";

export interface StatsEmptyWindowProps {
  window: StatsWindow;
  onShow90: () => void;
  onCustomRange: () => void;
}

export function StatsEmptyWindow({ window, onShow90, onCustomRange }: StatsEmptyWindowProps) {
  const t = useTranslations("agentPerformance.empty");
  const { captionText } = useWindowText();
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
