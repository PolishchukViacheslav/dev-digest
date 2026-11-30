/* /agents — Agents list (A2, L03). AgentCards + create. Selecting an agent
   navigates to the 5-tab editor at /agents/:id. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Dropdown, EmptyState, ErrorState, Skeleton, Icon } from "@devdigest/ui";
import { usePageCrumb } from "@/components/AppShell/pageCrumbContext";
import { useGetAgents } from "@/lib/hooks/useGetAgents";
import { useUpdateAgent } from "@/lib/hooks/useUpdateAgent";
import { routes } from "@/lib/routes";
import { AgentCard } from "../AgentCard/AgentCard";
import { CreateAgentModal } from "./_components/CreateAgentModal/CreateAgentModal";
import { DEFAULT_AGENT_TAB } from "../../constants";
import { ADD_MENU_WIDTH, TEMPLATES } from "./constants";
import { filterAgents } from "./helpers";
import { s } from "./styles";

export function AgentsListView() {
  const t = useTranslations("agents");
  const { data: agents, isLoading, isError, refetch } = useGetAgents();
  const update = useUpdateAgent();
  const [creating, setCreating] = React.useState(false);
  const [search, setSearch] = React.useState("");

  const list = filterAgents(agents ?? [], search);
  usePageCrumb([{ label: t("list.breadcrumbLab") }, { label: t("list.breadcrumb") }]);

  return (
    <>
      {creating && <CreateAgentModal onClose={() => setCreating(false)} />}
      <div style={s.page}>
        <div style={s.header}>
          <div style={s.headerText}>
            <h1 style={s.h1}>{t("list.title")}</h1>
            <p style={s.subtitle}>{t("list.subtitle")}</p>
          </div>
          <div className="dd-field" style={s.search}>
            <Icon.Search aria-hidden="true" size={13} style={s.searchIcon} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("list.searchPlaceholder")}
              aria-label={t("list.searchLabel")}
              style={s.searchInput}
            />
          </div>
          <Dropdown
            width={ADD_MENU_WIDTH}
            align="right"
            trigger={(props) => (
              <Button {...props} kind="primary" size="sm" icon="Plus" iconRight="ChevronDown">
                {t("list.addAgent")}
              </Button>
            )}
            items={[
              { label: t("list.createFromScratch"), icon: "Edit", onClick: () => setCreating(true) },
              { divider: true },
              ...TEMPLATES.map((tp) => ({
                label: tp,
                icon: "Cpu" as const,
                muted: true,
                onClick: () => setCreating(true),
              })),
            ]}
          />
        </div>

        {isLoading && (
          <div style={s.grid}>
            <Skeleton height={120} />
            <Skeleton height={120} />
            <Skeleton height={120} />
          </div>
        )}
        {isError && <ErrorState body={t("list.loadError")} onRetry={() => refetch()} />}
        {!isLoading && !isError && list.length === 0 && (
          <EmptyState
            icon="Cpu"
            title={t("list.emptyTitle")}
            body={t("list.emptyBody")}
            cta={t("list.emptyCta")}
            onCta={() => setCreating(true)}
          />
        )}
        {list.length > 0 && (
          <div style={s.grid}>
            {list.map((a) => (
              <AgentCard
                key={a.id}
                ag={a}
                href={routes.agent(a.id, { tab: DEFAULT_AGENT_TAB })}
                onToggle={(enabled) => update.mutate({ agentId: a.id, patch: { enabled } })}
              />
            ))}
          </div>
        )}
      </div>
    </>
  );
}
