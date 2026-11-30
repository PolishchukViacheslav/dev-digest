import { AgentEditorPageSkeleton } from "./_components/AgentEditorView/AgentEditorSkeleton";

/* Shown inside the shell the moment an agent link is clicked, until the page arrives. */
export default function AgentEditorLoading() {
  return <AgentEditorPageSkeleton />;
}
