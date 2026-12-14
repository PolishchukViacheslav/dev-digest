/* /eval/agents/:agentId — run history, trend and Compare of one agent (EP-AC16/17/29). */
import { EvalAgentView } from "./_components/EvalAgentView/EvalAgentView";

export default async function EvalAgentPage({ params }: { params: Promise<{ agentId: string }> }) {
  const { agentId } = await params;
  return <EvalAgentView agentId={agentId} />;
}
