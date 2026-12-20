import { Icon } from "@devdigest/ui";
import { agentColor, tint } from "@/lib/agentStats";
import { s } from "./styles";

/** The Cpu icon tile in the agent's stable colour (decision Q18). */
export function AgentTile({ agentId }: { agentId: string }) {
  const color = agentColor(agentId);
  return (
    <span aria-hidden="true" style={s.tile(color, tint(color))}>
      <Icon.Cpu size={15} />
    </span>
  );
}
