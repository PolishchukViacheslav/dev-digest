/* Placeholders for the Skill Editor: the editor pane while the skill loads (SkillDetailView), and the
   whole screen while the route loads (loading.tsx). No 'use client' and a leaf import of Skeleton,
   so the server-rendered loading.tsx can use them too. */
import { Skeleton } from "@devdigest/ui/primitives/Skeleton";
import { s } from "./styles";

export function SkillEditorSkeleton() {
  return (
    <div style={s.loading}>
      <Skeleton height={24} width={240} />
      <Skeleton height={200} />
    </div>
  );
}

export function SkillDetailSkeleton() {
  return (
    <div style={s.layout}>
      <div style={s.sidebar} />
      <SkillEditorSkeleton />
    </div>
  );
}
