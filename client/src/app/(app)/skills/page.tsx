import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { SkillsListView } from "./_components/SkillsListView/SkillsListView";

/* Route: /skills (Skills list). Thin server entry; the client view lives in
   _components/SkillsListView. */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("skills");
  return { title: t("page.heading") };
}

export default function SkillsPage() {
  return <SkillsListView />;
}
