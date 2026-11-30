/* PageCrumb — sets the shell's breadcrumb from a Server Component (a not-found page), which can't
   call usePageCrumb itself. Renders nothing. */
"use client";

import type { Crumb } from "@devdigest/ui";
import { usePageCrumb } from "./pageCrumbContext";

export function PageCrumb({ crumb }: { crumb: Crumb[] }) {
  usePageCrumb(crumb);
  return null;
}
