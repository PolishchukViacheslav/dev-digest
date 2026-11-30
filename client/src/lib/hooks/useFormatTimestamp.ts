import React from "react";
import { type DateTimeFormatOptions, useFormatter } from "next-intl";

/** How much of a timestamp to show: date and time, or the time of day only. */
export type TimestampStyle = "dateTime" | "time";

const STYLES = {
  dateTime: { dateStyle: "medium", timeStyle: "short" },
  time: { timeStyle: "medium" },
} as const satisfies Record<TimestampStyle, DateTimeFormatOptions>;

/**
 * Returns `format(iso, style)`, which formats an API timestamp with the app's locale and time zone
 * (next-intl config), not the browser's locale. A value that doesn't parse is shown as it is.
 */
export function useFormatTimestamp(): (iso: string, style?: TimestampStyle) => string {
  const format = useFormatter();
  return React.useCallback(
    (iso, style = "dateTime") => {
      const date = new Date(iso);
      return Number.isNaN(date.getTime()) ? iso : format.dateTime(date, STYLES[style]);
    },
    [format],
  );
}
