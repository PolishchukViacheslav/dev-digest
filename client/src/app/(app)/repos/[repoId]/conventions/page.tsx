import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ConventionsView } from "./_components/ConventionsView/ConventionsView";

/* Route: /repos/:repoId/conventions. Extract house rules from the repo, decide each candidate, and
   turn the accepted ones into a skill. Thin server entry; the client view loads the data. */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("conventions");
  return { title: t("page.crumbConventions") };
}

export default async function ConventionsPage({ params }: { params: Promise<{ repoId: string }> }) {
  const { repoId } = await params;
  return <ConventionsView repoId={repoId} />;
}
