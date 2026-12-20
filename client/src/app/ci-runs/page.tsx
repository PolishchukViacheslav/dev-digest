import type { Metadata } from "next";
import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { CiRunsTableSkeleton } from "@/components/CiRunsTable/CiRunsTableSkeleton";
import { CiRunsView } from "./_components/CiRunsView/CiRunsView";

/* Route: /ci-runs. Thin server entry. The view reads its filters from the URL (useSearchParams),
   so it sits under a Suspense boundary. */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("ci.page");
  return { title: t("metaTitle") };
}

export default function CiRunsPage() {
  return (
    <Suspense fallback={<CiRunsTableSkeleton />}>
      <CiRunsView />
    </Suspense>
  );
}
