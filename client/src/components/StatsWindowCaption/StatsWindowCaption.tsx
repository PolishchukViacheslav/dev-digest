/* StatsWindowCaption — the window the server resolved, in words, beside the picker; plus
   "No data before <date>" when the scope's earliest stored run is later than the window start (APD-AC6). */
"use client";

import { useTranslations } from "next-intl";
import type { StatsWindow } from "@devdigest/shared";
import { formatUtcDay } from "@/lib/statsWindow";
import { s } from "./styles";
import { useWindowText } from "./useWindowText";

export interface StatsWindowCaptionProps {
  window: StatsWindow;
  /** Earliest stored run of the screen's scope (ISO), or null without runs. */
  dataSince: string | null;
}

export function StatsWindowCaption({ window, dataSince }: StatsWindowCaptionProps) {
  const t = useTranslations("agentPerformance.window");
  const { captionText } = useWindowText();
  const startsBeforeData = dataSince != null && Date.parse(dataSince) > Date.parse(window.start);
  const sinceYear = dataSince != null && dataSince.slice(0, 4) !== String(new Date().getUTCFullYear());
  return (
    <span style={s.caption}>
      {captionText(window)}
      {dataSince != null && startsBeforeData && (
        <span style={s.since}> · {t("dataSince", { date: formatUtcDay(dataSince, sinceYear) })}</span>
      )}
    </span>
  );
}
