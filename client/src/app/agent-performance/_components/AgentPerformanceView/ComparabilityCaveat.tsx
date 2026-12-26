import { useTranslations } from "next-intl";
import type { AgentStatsRow } from "@devdigest/shared";
import { Icon } from "@devdigest/ui";
import { s } from "./styles";

type ComparabilityCaveatProps = {
  /** Agents that ran in the period. */
  agents: AgentStatsRow[];
  /** Pull requests (repository + PR number) every one of them reviewed. */
  sharedTaskCount: number;
};

/** Shown when the agents reviewed different pull requests, so their rates are not directly comparable (CI-AC33, Q22). */
export function ComparabilityCaveat({ agents, sharedTaskCount }: ComparabilityCaveatProps) {
  const t = useTranslations("agentPerformance.caveat");
  return (
    <div style={s.caveat}>
      <Icon.AlertTriangle aria-hidden="true" size={15} style={s.caveatIcon} />
      <div>
        <p style={s.caveatTitle}>{t("title")}</p>
        <p style={s.caveatBody}>{t("body", { shared: sharedTaskCount })}</p>
        <ul style={s.caveatList}>
          {agents.map((a) => (
            <li key={a.agent_id}>{t("agentTasks", { name: a.name, count: a.task_count })}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
