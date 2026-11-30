/* /agents/:id — Agent Editor (A2, L03). Left agent list + Config editor
   (model + system prompt). Tab state lives in ?tab=. Ported from
   screen_agents.jsx. */
"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, ButtonLink, Dropdown, ErrorState, Skeleton, Icon, Badge } from "@devdigest/ui";
import { AppShell } from "@/components/AppShell/AppShell";
import { NotFoundState } from "@/components/NotFoundState/NotFoundState";
import { AgentCard } from "../_components/AgentCard/AgentCard";
import { useGetAgents } from "@/lib/hooks/useGetAgents";
import { useGetAgent } from "@/lib/hooks/useGetAgent";
import { useUpdateAgent } from "@/lib/hooks/useUpdateAgent";
import { ApiError } from "@/lib/api";
import type { AgentTab } from "../constants";
import { toAgentTab } from "../helpers";
import { AgentEditor } from "./_components/AgentEditor/AgentEditor";
import { ADD_MENU_WIDTH } from "./constants";
import { s } from "./styles";

export default function AgentEditorPage() {
  const params = useParams<{ id: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const t = useTranslations("agents");
  const { id } = params;

  const { data: agents } = useGetAgents();
  const { data: agent, isLoading, isError, error, refetch } = useGetAgent(id);
  const update = useUpdateAgent();

  const tab = toAgentTab(search.get("tab"));
  const setTab = (next: AgentTab) => {
    const sp = new URLSearchParams(search.toString());
    sp.set("tab", next);
    router.replace(`/agents/${id}?${sp.toString()}`);
  };

  const crumb = [
    { label: "Skills Lab" },
    { label: "Agents", href: "/agents" },
    { label: agent?.name ?? "Agent" },
  ];

  // No agent with this id (a stale link, or it was deleted): retrying won't help.
  if (error instanceof ApiError && error.status === 404) {
    return (
      <AppShell crumb={crumb}>
        <NotFoundState
          title={t("editor.notFoundTitle")}
          body={t("editor.notFoundBody")}
          backHref="/agents"
          backLabel={t("editor.backToAgents")}
        />
      </AppShell>
    );
  }

  if (isError || (!isLoading && !agent)) {
    return (
      <AppShell crumb={crumb}>
        <ErrorState
          fullScreen
          title="Couldn’t load this agent"
          body={error instanceof ApiError ? error.message : "The agent could not be loaded."}
          onRetry={() => refetch()}
        />
      </AppShell>
    );
  }

  return (
    <AppShell crumb={crumb}>
      <div style={s.layout}>
        {/* left: agent list */}
        <div style={s.sidebar}>
          <div style={s.sidebarHeader}>
            <div style={s.sidebarTitleRow}>
              <h1 style={s.sidebarTitle}>Agents</h1>
              <Dropdown
                width={ADD_MENU_WIDTH}
                align="right"
                trigger={(props) => (
                  <Button {...props} kind="primary" size="sm" icon="Plus">
                    Add
                  </Button>
                )}
                items={[{ label: "Create from scratch", icon: "Edit", onClick: () => router.push("/agents") }]}
              />
            </div>
          </div>
          <div style={s.agentList}>
            {(agents ?? []).map((a) => (
              <AgentCard
                key={a.id}
                ag={a}
                active={a.id === id}
                href={`/agents/${a.id}?tab=${tab}`}
                onToggle={(enabled) => update.mutate({ agentId: a.id, patch: { enabled } })}
                // Deleting the agent open in the editor leaves its (now 404) page.
                onDeleted={a.id === id ? () => router.replace("/agents") : undefined}
              />
            ))}
          </div>
        </div>

        {/* editor */}
        {isLoading || !agent ? (
          <div style={s.loading}>
            <Skeleton height={24} width={240} />
            <Skeleton height={200} />
          </div>
        ) : (
          <div style={s.editor}>
            <div style={s.editorHeader}>
              <Icon.Cpu size={18} style={s.agentIcon} />
              <h1 style={s.agentName}>{agent.name}</h1>
              <Badge color="var(--text-secondary)" mono>
                {agent.provider}/{agent.model}
              </Badge>
              {!agent.enabled && <Badge color="var(--text-muted)">disabled</Badge>}
              <div style={s.headerActions}>
                <ButtonLink as={Link} href="/" kind="secondary" size="sm" icon="GitPullRequest">
                  Run on a PR…
                </ButtonLink>
              </div>
            </div>
            <div style={s.editorBody}>
              <AgentEditor agent={agent} tab={tab} onTab={setTab} />
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
