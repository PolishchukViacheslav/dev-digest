import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PrDetailView } from "./_components/PrDetailView";
import { toPrNumber } from "./helpers";

/* Route: /repos/:repoId/pulls/:number (PR detail). Thin server entry: it validates the PR number and
   renders the client view, which loads the PR and reads its tab and open trace from the URL. */
type Props = { params: Promise<{ repoId: string; number: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { number } = await params;
  if (toPrNumber(number) == null) notFound();
  const t = await getTranslations("prReview");
  return { title: t("detail.metaTitle", { number }) };
}

export default async function PrDetailPage({ params }: Props) {
  const { repoId, number } = await params;
  const prNumber = toPrNumber(number);
  // Anything but digits can never match a PR.
  if (prNumber == null) notFound();
  return <PrDetailView repoId={repoId} prNumber={prNumber} />;
}
