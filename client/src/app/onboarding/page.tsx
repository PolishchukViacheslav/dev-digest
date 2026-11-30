import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AddRepoView } from "./_components/AddRepoView/AddRepoView";

/* Add-repository route — /onboarding. Thin server entry outside the (app) group: a full-screen
   form with no shell. The screen lives in _components/AddRepoView. */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("common");
  return { title: t("addRepo.metaTitle") };
}

export default function AddRepoPage() {
  return <AddRepoView />;
}
