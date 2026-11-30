/* pageCrumbContext.ts — lets a page set the breadcrumb of the shell that wraps it. AppShell is rendered
   once by the (app) layout, so pages can't pass it a prop; the crumb often depends on client data (a
   repo, agent or skill name), so it can't come from the server either. AppShell holds the crumb state
   and provides its setter here. No 'use client' (a context and a hook, no component); only client
   modules import it, because createContext throws in a Server Component. */
import React from "react";
import type { Crumb } from "@devdigest/ui";

export const PageCrumbContext = React.createContext<(crumb: Crumb[]) => void>(() => {});

/**
 * Show `crumb` in the shell's top bar while the calling page is mounted. It is set in a layout effect,
 * so it is in place before the browser paints a client navigation (the server render has no crumb),
 * and cleared when the page unmounts, so the next page (or its loading.tsx) never shows a stale one.
 */
export function usePageCrumb(crumb: Crumb[]): void {
  const setCrumb = React.useContext(PageCrumbContext);
  // Keyed by content: callers build a new array every render.
  const key = JSON.stringify(crumb);
  React.useLayoutEffect(() => {
    setCrumb(JSON.parse(key) as Crumb[]);
    return () => setCrumb([]);
  }, [key, setCrumb]);
}
