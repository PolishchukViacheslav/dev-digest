/* Placeholders for the Agent Editor: the editor pane while the agent loads (AgentEditorView), and the
   whole screen while the route loads (loading.tsx). No 'use client' and a leaf import of Skeleton,
   so the server-rendered loading.tsx can use them too. */
import { Skeleton } from "@devdigest/ui/primitives/Skeleton";
import { s } from "../../styles";

export function AgentEditorSkeleton() {
  return (
    <div style={s.loading}>
      <Skeleton height={24} width={240} />
      <Skeleton height={200} />
    </div>
  );
}

export function AgentEditorPageSkeleton() {
  return (
    <div style={s.layout}>
      <div style={s.sidebar} />
      <AgentEditorSkeleton />
    </div>
  );
}
