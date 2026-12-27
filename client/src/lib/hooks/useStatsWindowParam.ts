"use client";

import React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type StatsWindowParam, parseWindowSearchParams, todayUtc, windowSearchParams } from "../statsWindow";

/** The stats window of the page URL and a setter that writes it back (`router.replace`, no scroll),
 *  keeping every other parameter (tab, trace, sort, dir). An invalid URL window reads as 30 days. */
export function useStatsWindowParam(): {
  window: StatsWindowParam;
  setWindow: (next: StatsWindowParam) => void;
} {
  const search = useSearchParams();
  const pathname = usePathname() ?? "";
  const router = useRouter();
  const searchString = search?.toString() ?? "";

  // Re-derived when the URL changes; "today" only matters for validating a custom range.
  const window = React.useMemo(
    () => parseWindowSearchParams(new URLSearchParams(searchString), todayUtc()),
    [searchString],
  );

  const setWindow = React.useCallback(
    (next: StatsWindowParam) => {
      const params = windowSearchParams(next, new URLSearchParams(searchString));
      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    },
    [router, pathname, searchString],
  );

  return { window, setWindow };
}
