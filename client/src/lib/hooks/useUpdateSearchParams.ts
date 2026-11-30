import React from "react";

/** How a search-param change enters the browser history. */
export type HistoryMode = "replace" | "push";

/**
 * Returns `update(patch, mode)`, which writes view state (tab, filter, open drawer) into the URL's
 * search params without a server round trip: a `null` value removes the param, the rest of the URL
 * is kept. Read the params with `useSearchParams()`.
 *
 * It calls the History API instead of `router.replace`. On a dynamic route, `router.replace` with a
 * new search string fetches a fresh RSC payload from the Next server on every click
 * (`staleTimes.dynamic` is 0); Next 15 patches `history.pushState`/`replaceState` so
 * `useSearchParams` and `usePathname` follow the new URL, and back/forward restore it.
 * `replace` (default) keeps one history entry per page; `push` adds one, so Back undoes the change.
 */
export function useUpdateSearchParams(): (patch: Record<string, string | null>, mode?: HistoryMode) => void {
  return React.useCallback((patch, mode = "replace") => {
    // Read the live URL, not a render-time snapshot, so two updates in one event both apply.
    const sp = new URLSearchParams(window.location.search);
    for (const [key, value] of Object.entries(patch)) {
      if (value == null) sp.delete(key);
      else sp.set(key, value);
    }
    const qs = sp.toString();
    const url = `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`;
    if (mode === "push") window.history.pushState(null, "", url);
    else window.history.replaceState(null, "", url);
  }, []);
}
