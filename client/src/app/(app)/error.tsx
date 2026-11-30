/* Error boundary for the screens in the shell: a render-time exception in a page shows this inside
   the shell (sidebar and top bar stay usable), with a retry that re-renders the failed page. An error
   in the shell itself reaches the root error.tsx. */
"use client";

import { useTranslations } from "next-intl";
import { ErrorState } from "@devdigest/ui";

export default function AppError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations("common");
  return (
    <ErrorState fullScreen title={t("errorBoundary.title")} body={t("errorBoundary.body")} onRetry={reset} />
  );
}
