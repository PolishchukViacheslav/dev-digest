import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PullsView } from "./_components/PullsView/PullsView";

/* Route: /repos/:repoId/pulls (PR list). Thin server entry: the view reads the list filters from the
   URL itself (useSearchParams), so changing one doesn't re-render this page on the server. */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("prReview");
  return { title: t("list.title") };
}

export default async function PullsPage({ params }: { params: Promise<{ repoId: string }> }) {
  const { repoId } = await params;
  return <PullsView repoId={repoId} />;
}
