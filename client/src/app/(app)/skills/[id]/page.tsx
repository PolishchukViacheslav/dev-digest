import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { SkillDetailView } from "./_components/SkillDetailView/SkillDetailView";

/* Route: /skills/:id (Skill Editor). Thin server entry; the tab lives in ?tab= and is
   read by the client view. */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("skills");
  return { title: t("detail.crumbSkill") };
}

export default async function SkillPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SkillDetailView skillId={id} />;
}
