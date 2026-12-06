import { SkillDetailView } from "./_components/SkillDetailView/SkillDetailView";

/* Route: /skills/:id (Skill Editor). Thin server entry; the tab lives in ?tab= and is
   read by the client view. */
export default async function SkillPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SkillDetailView skillId={id} />;
}
