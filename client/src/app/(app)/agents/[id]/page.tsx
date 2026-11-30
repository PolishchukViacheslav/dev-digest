import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AgentEditorView } from "./_components/AgentEditorView/AgentEditorView";

/* Route: /agents/:id (Agent Editor). Thin server entry; the client view loads the agent and reads
   the tab from ?tab=. */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("agents");
  return { title: t("editor.agentFallback") };
}

export default async function AgentEditorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AgentEditorView agentId={id} />;
}
