"use client";

import { useTranslations } from "next-intl";
import { Skeleton } from "@devdigest/ui";
import { s } from "./styles";

const ROWS = [0, 1, 2, 3, 4];

/** Loading placeholder shaped like the CI runs table. */
export function CiRunsTableSkeleton({ rows = ROWS.length }: { rows?: number }) {
  const t = useTranslations("ci");
  return (
    <div role="status" aria-label={t("runs.loading")} style={{ ...s.frame, ...s.skeleton }}>
      <Skeleton height={12} width="60%" />
      {ROWS.slice(0, rows).map((i) => (
        <Skeleton key={i} height={28} />
      ))}
    </div>
  );
}
