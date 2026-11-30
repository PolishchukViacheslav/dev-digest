/* Error boundary for every route under the root layout: a render-time exception shows
   this instead of a blank screen, with a retry that re-renders the failed segment. */
"use client";

import { useTranslations } from "next-intl";
import { ErrorState } from "@devdigest/ui";

export default function RouteError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations("common");
  return (
    <ErrorState fullScreen title={t("errorBoundary.title")} body={t("errorBoundary.body")} onRetry={reset} />
  );
}
