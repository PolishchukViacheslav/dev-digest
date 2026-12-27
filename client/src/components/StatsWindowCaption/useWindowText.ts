"use client";

import { useTranslations } from "next-intl";
import type { StatsWindow } from "@devdigest/shared";
import { type StatsWindowParam, captionParts, pickerLabel } from "@/lib/statsWindow";

/** The window as words, from the one set of messages: the picker button label and the caption
 *  ("30 days · Nov 28 – now", "1 day · Dec 27 00:00 UTC – now", "Dec 1 – Dec 10"). */
export function useWindowText() {
  const t = useTranslations("agentPerformance.window");
  return {
    pickerText(param: StatsWindowParam): string {
      const { presetDays, start, end } = pickerLabel(param);
      return presetDays != null ? t("preset", { days: presetDays }) : t("range", { start, end });
    },
    captionText(window: StatsWindow): string {
      const { presetDays, start, startAtMidnight, end } = captionParts(window);
      const range = t("range", {
        start: startAtMidnight ? t("dayStart", { date: start }) : start,
        end: end ?? t("now"),
      });
      return presetDays != null ? t("caption", { label: t("preset", { days: presetDays }), range }) : range;
    },
  };
}
