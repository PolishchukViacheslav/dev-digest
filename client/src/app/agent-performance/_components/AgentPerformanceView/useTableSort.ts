"use client";

import React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { FIRST_DIR, type SortKey, type TableSort } from "./constants";
import { parseSort, sortSearchParams } from "./helpers";

/** The table's sort as the page URL carries it (`sort`, `dir`), and a setter that writes it back with
 *  `router.replace`, keeping the window and every other parameter. No request is involved (APD-AC15). */
export function useTableSort(): { sort: TableSort; activate: (key: SortKey) => void } {
  const search = useSearchParams();
  const pathname = usePathname() ?? "";
  const router = useRouter();
  const searchString = search?.toString() ?? "";

  const sort = React.useMemo(() => parseSort(new URLSearchParams(searchString)), [searchString]);

  /** A new column starts in its natural direction; the active column reverses. */
  const activate = React.useCallback(
    (key: SortKey) => {
      const next: TableSort =
        key === sort.sort
          ? { sort: key, dir: sort.dir === "asc" ? "desc" : "asc" }
          : { sort: key, dir: FIRST_DIR[key] };
      const params = sortSearchParams(next, new URLSearchParams(searchString));
      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    },
    [router, pathname, searchString, sort],
  );

  return { sort, activate };
}
