/* MultiAgentView — /multi-agent. Decides what to show from the data and the URL:
   - no enabled agent → "No agents selected" with a Configure run call to action;
   - `?new=1`, or no run exists yet → Configure run;
   - otherwise the results of `?run=`, or of the most recent run. */
"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell/AppShell";
import { enabledAgents } from "@/components/AgentPicker/helpers";
import { useAgents } from "@/lib/hooks/agents";
import { useGetMultiAgentRun } from "@/lib/hooks/useGetMultiAgentRun";
import { useGetMultiAgentRuns } from "@/lib/hooks/useGetMultiAgentRuns";
import { AGENTS_HREF, PARAM, type ResultView } from "../../constants";
import { agentOrderIds, parseAgentIds, parseView, withParams } from "../../helpers";
import { ConfigureRun } from "../ConfigureRun/ConfigureRun";
import { RunResults } from "../RunResults/RunResults";
import { s } from "./styles";

const PAGE_PATH = "/multi-agent";

export function MultiAgentView() {
  const t = useTranslations("runs.page");
  const router = useRouter();
  const search = useSearchParams();
  const agents = useAgents();
  const recent = useGetMultiAgentRuns();

  const runParam = search.get(PARAM.run);
  const wantsNew = search.get(PARAM.new) === "1";
  const recentRuns = recent.data ?? [];
  const enabled = enabledAgents(agents.data);
  // `?run=` wins; without it the most recent run is shown, and none at all means Configure run.
  const configuring = wantsNew || (!runParam && recent.isSuccess && recentRuns.length === 0);
  const activeRunId = configuring ? null : (runParam ?? recentRuns[0]?.id ?? null);
  const run = useGetMultiAgentRun(activeRunId);

  const go = (updates: Record<string, string | null>, replace = false) => {
    const url = `${PAGE_PATH}${withParams(search, updates)}`;
    if (replace) router.replace(url, { scroll: false });
    else router.push(url, { scroll: false });
  };

  const agentOrder = agentOrderIds(agents.data);
  const title = t("title");
  const crumb = [{ label: title, href: PAGE_PATH }];

  if (agents.isError) {
    return (
      <AppShell crumb={crumb}>
        <ErrorState title={t("loadError")} onRetry={() => void agents.refetch()} />
      </AppShell>
    );
  }

  const loading = agents.isLoading || (!runParam && !wantsNew && recent.isLoading);
  if (loading) {
    return (
      <AppShell crumb={crumb}>
        <PageSkeleton label={t("loading")} />
      </AppShell>
    );
  }

  if (enabled.length === 0) {
    return (
      <AppShell crumb={crumb}>
        <EmptyState
          icon="Cpu"
          title={t("noAgents.title")}
          body={t("noAgents.body")}
          cta={t("noAgents.cta")}
          onCta={() => router.push(AGENTS_HREF)}
        />
      </AppShell>
    );
  }

  if (configuring) {
    const preselectedPrId = search.get(PARAM.pr);
    const preselectedAgentIds = parseAgentIds(search.get(PARAM.agents));
    return (
      <AppShell crumb={[...crumb, { label: t("crumbConfigure") }]}>
        <ConfigureRun
          // A new URL (another PR or agent set) starts a fresh form.
          key={`${preselectedPrId ?? ""}|${preselectedAgentIds.join(",")}`}
          agents={enabled}
          agentOrder={agentOrder}
          preselectedPrId={preselectedPrId}
          preselectedAgentIds={preselectedAgentIds}
          onStarted={(runId) =>
            go({
              [PARAM.run]: runId,
              [PARAM.new]: null,
              [PARAM.pr]: null,
              [PARAM.agents]: null,
              [PARAM.trace]: null,
            })
          }
        />
      </AppShell>
    );
  }

  if (run.isError) {
    return (
      <AppShell crumb={crumb}>
        <ErrorState title={t("runError")} onRetry={() => void run.refetch()} />
      </AppShell>
    );
  }

  const result = run.data;
  if (!result) {
    return (
      <AppShell crumb={crumb}>
        <PageSkeleton label={t("loading")} />
      </AppShell>
    );
  }

  const view: ResultView = parseView(search.get(PARAM.view));
  return (
    <AppShell crumb={[...crumb, { label: t("crumbPr", { number: result.pr_number ?? 0 }) }]}>
      <RunResults
        run={result}
        recent={recentRuns}
        agentOrder={agentOrder}
        view={view}
        traceRunId={search.get(PARAM.trace)}
        onView={(next) => go({ [PARAM.view]: next }, true)}
        onConfigure={() =>
          go({
            [PARAM.new]: "1",
            [PARAM.run]: null,
            [PARAM.trace]: null,
            [PARAM.pr]: result.pr_id,
            [PARAM.agents]: result.columns.map((c) => c.agent_id).join(","),
          })
        }
        onStartNew={() =>
          go({
            [PARAM.new]: "1",
            [PARAM.run]: null,
            [PARAM.trace]: null,
            [PARAM.pr]: null,
            [PARAM.agents]: null,
          })
        }
        onSelectRun={(runId) => go({ [PARAM.run]: runId, [PARAM.trace]: null, [PARAM.new]: null })}
        onTrace={(runId) => go({ [PARAM.trace]: runId })}
      />
    </AppShell>
  );
}

function PageSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} style={s.skeleton}>
      <Skeleton height={28} width={280} />
      <div style={s.skeletonRow}>
        <Skeleton height={220} />
        <Skeleton height={220} />
        <Skeleton height={220} />
      </div>
    </div>
  );
}
