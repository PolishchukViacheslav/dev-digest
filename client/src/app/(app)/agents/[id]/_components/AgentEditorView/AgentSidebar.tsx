"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, Dropdown } from "@devdigest/ui";
import { useGetAgents } from "@/lib/hooks/useGetAgents";
import { useUpdateAgent } from "@/lib/hooks/useUpdateAgent";
import { routes } from "@/lib/routes";
import { AgentCard } from "../../../_components/AgentCard/AgentCard";
import type { AgentTab } from "../../../constants";
import { ADD_MENU_WIDTH } from "../../constants";
import { s } from "../../styles";

/** The Agent Editor's agent list: every agent as a card (opening it on the same tab), with the
 *  enabled toggle and an Add menu. */
export function AgentSidebar({ activeId, tab }: { activeId: string; tab: AgentTab }) {
  const t = useTranslations("agents");
  const router = useRouter();
  const { data: agents } = useGetAgents();
  const update = useUpdateAgent();
  return (
    <div style={s.sidebar}>
      <div style={s.sidebarHeader}>
        <div style={s.sidebarTitleRow}>
          <h1 style={s.sidebarTitle}>{t("editor.listTitle")}</h1>
          <Dropdown
            width={ADD_MENU_WIDTH}
            align="right"
            trigger={(props) => (
              <Button {...props} kind="primary" size="sm" icon="Plus">
                {t("editor.add")}
              </Button>
            )}
            items={[
              {
                label: t("editor.createFromScratch"),
                icon: "Edit",
                onClick: () => router.push(routes.agents()),
              },
            ]}
          />
        </div>
      </div>
      <div style={s.agentList}>
        {(agents ?? []).map((a) => (
          <AgentCard
            key={a.id}
            ag={a}
            active={a.id === activeId}
            href={routes.agent(a.id, { tab })}
            onToggle={(enabled) => update.mutate({ agentId: a.id, patch: { enabled } })}
            // Deleting the agent open in the editor leaves its (now 404) page.
            onDeleted={a.id === activeId ? () => router.replace(routes.agents()) : undefined}
          />
        ))}
      </div>
    </div>
  );
}
