/* /agents/:id — Agent Editor (A2, L03): the agent list on the left (AgentSidebar), the open agent's
   header and tabbed editor on the right. The tab lives in ?tab=; switching it doesn't call the Next
   server. Ported from screen_agents.jsx. */
"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Badge, ButtonLink, ErrorState, Icon } from "@devdigest/ui";
import { usePageCrumb } from "@/components/AppShell/pageCrumbContext";
import { NotFoundState } from "@/components/NotFoundState/NotFoundState";
import { ApiError } from "@/lib/api";
import { useGetAgent } from "@/lib/hooks/useGetAgent";
import { useUpdateSearchParams } from "@/lib/hooks/useUpdateSearchParams";
import { routes, SEARCH_PARAM } from "@/lib/routes";
import type { AgentTab } from "../../../constants";
import { toAgentTab } from "../../../helpers";
import { s } from "../../styles";
import { AgentEditor } from "../AgentEditor/AgentEditor";
import { AgentEditorSkeleton } from "./AgentEditorSkeleton";
import { AgentSidebar } from "./AgentSidebar";

export function AgentEditorView({ agentId }: { agentId: string }) {
  const t = useTranslations("agents");
  const search = useSearchParams();
  const updateSearch = useUpdateSearchParams();
  const { data: agent, isLoading, isError, error, refetch } = useGetAgent(agentId);

  const tab = toAgentTab(search.get(SEARCH_PARAM.tab));
  const setTab = (next: AgentTab) => updateSearch({ [SEARCH_PARAM.tab]: next });

  usePageCrumb([
    { label: t("list.breadcrumbLab") },
    { label: t("list.breadcrumb"), href: routes.agents() },
    { label: agent?.name ?? t("editor.agentFallback") },
  ]);

  // No agent with this id (a stale link, or it was deleted): retrying won't help.
  if (error instanceof ApiError && error.status === 404) {
    return (
      <NotFoundState
        title={t("editor.notFoundTitle")}
        body={t("editor.notFoundBody")}
        backHref={routes.agents()}
        backLabel={t("editor.backToAgents")}
      />
    );
  }

  if (isError || (!isLoading && !agent)) {
    return (
      <ErrorState
        fullScreen
        title={t("editor.loadErrorTitle")}
        body={error instanceof ApiError ? error.message : t("editor.loadErrorBody")}
        onRetry={() => refetch()}
      />
    );
  }

  return (
    <div style={s.layout}>
      <AgentSidebar activeId={agentId} tab={tab} />
      {isLoading || !agent ? (
        <AgentEditorSkeleton />
      ) : (
        <div style={s.editor}>
          <div style={s.editorHeader}>
            <Icon.Cpu size={18} style={s.agentIcon} />
            <h1 style={s.agentName}>{agent.name}</h1>
            <Badge color="var(--text-secondary)" mono>
              {agent.provider}/{agent.model}
            </Badge>
            {!agent.enabled && <Badge color="var(--text-muted)">{t("editor.disabled")}</Badge>}
            <div style={s.headerActions}>
              {/* The root page opens the active repo's PR list. */}
              <ButtonLink as={Link} href={routes.home()} kind="secondary" size="sm" icon="GitPullRequest">
                {t("editor.runOnPr")}
              </ButtonLink>
            </div>
          </div>
          <div style={s.editorBody}>
            <AgentEditor agent={agent} tab={tab} onTab={setTab} />
          </div>
        </div>
      )}
    </div>
  );
}
