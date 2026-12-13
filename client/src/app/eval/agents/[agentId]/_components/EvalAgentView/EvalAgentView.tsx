"use client";

import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Badge, Button, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell/AppShell";
import { EvalMetricTiles } from "@/components/EvalMetricTiles/EvalMetricTiles";
import { NotFoundState } from "@/components/NotFoundState/NotFoundState";
import { ApiError } from "@/lib/api";
import { latestFinished, previousFinished } from "@/lib/evalFormat";
import { useAgent } from "@/lib/hooks/agents";
import { useGetEvalCases } from "@/lib/hooks/useGetEvalCases";
import { useGetEvalRuns } from "@/lib/hooks/useGetEvalRuns";
import { useStartEvalRun } from "@/lib/hooks/useStartEvalRun";
import { CalloutBanner } from "./CalloutBanner";
import { CompareModal } from "./CompareModal";
import { RunHistoryTable } from "./RunHistoryTable";
import { TrendChart } from "./TrendChart";
import { trendRuns } from "./helpers";
import { s } from "./styles";

const RUN_ERROR_KEYS = ["running", "no_cases", "config_error"] as const;

export function EvalAgentView({ agentId }: { agentId: string }) {
  const t = useTranslations("eval.agentPage");
  const tp = useTranslations("eval.page");
  const tr = useTranslations("eval.evalsTab.runError");
  const tc = useTranslations("eval.common");
  const agentQ = useAgent(agentId);
  const runsQ = useGetEvalRuns(agentId);
  const runs = runsQ.data?.runs ?? [];
  const latest = latestFinished(runs);
  const previous = previousFinished(runs);
  const casesQ = useGetEvalCases(agentId, latest?.id ?? null);
  const start = useStartEvalRun();
  const [selected, setSelected] = useState<string[]>([]);
  const [comparing, setComparing] = useState(false);

  const crumb = [
    { label: tp("crumbSkillsLab") },
    { label: tp("crumbEvalDashboard"), href: "/eval" },
    { label: agentQ.data?.name ?? tp("crumbAgentEval") },
  ];

  if (agentQ.error instanceof ApiError && agentQ.error.status === 404) {
    return (
      <AppShell crumb={crumb}>
        <NotFoundState title={t("notFound")} body="" backHref="/eval" backLabel={t("back")} />
      </AppShell>
    );
  }
  if (agentQ.isError || runsQ.isError) {
    return (
      <AppShell crumb={crumb}>
        <ErrorState
          fullScreen
          title={tc("loadError")}
          onRetry={() => {
            void agentQ.refetch();
            void runsQ.refetch();
          }}
        />
      </AppShell>
    );
  }

  const agent = agentQ.data;
  const running = runs.find((r) => r.status === "running");
  const trend = trendRuns(runs);
  const trends = {
    recall: trend.map((r) => r.metrics?.recall ?? 0),
    precision: trend.map((r) => r.metrics?.precision ?? 0),
    citation: trend.map((r) => r.metrics?.citation_pass_rate ?? 0),
  };
  const toggle = (id: string) =>
    setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  // base = the older of the two selected runs (runs arrive newest first)
  const ordered = runs.filter((r) => selected.includes(r.id));
  const baseId = ordered[1]?.id ?? "";
  const headId = ordered[0]?.id ?? "";

  const errCode = start.error instanceof ApiError ? start.error.code : undefined;
  const errKey = RUN_ERROR_KEYS.find((k) => k === errCode) ?? "generic";
  const noCases = casesQ.data !== undefined && casesQ.data.length === 0;

  return (
    <AppShell crumb={crumb}>
      <div style={s.page}>
        <Link href="/eval" style={s.muted}>
          ‹ {t("back")}
        </Link>
        <div style={s.head}>
          {agent ? <h1 style={s.title}>{agent.name}</h1> : <Skeleton height={24} width={200} />}
          {agent && (
            <Badge color="var(--text-secondary)" mono>
              {agent.provider}/{agent.model}
            </Badge>
          )}
          <div style={s.spacer}>
            <Button
              kind="primary"
              loading={start.isPending}
              disabled={!!running || noCases}
              onClick={() => start.mutate(agentId)}
            >
              {running ? t("running", { done: running.progress.done, total: running.progress.total }) : t("runEval")}
            </Button>
          </div>
        </div>
        <p style={s.subtitle}>{t("subtitle")}</p>
        {start.isError && (
          <div role="alert" style={s.error}>
            {tr(errKey)}
          </div>
        )}

        {runsQ.isLoading ? (
          <Skeleton height={120} />
        ) : runs.length === 0 ? (
          <EmptyState title={noCases ? t("emptyNoCases") : t("emptyNoRuns")} />
        ) : (
          <>
            {runsQ.data?.callout && <CalloutBanner callout={runsQ.data.callout} />}
            <EvalMetricTiles latest={latest} previous={previous} variant="page" trends={trends} />
            {!latest && <p style={s.muted}>{t("emptyNoRuns")}</p>}
            <TrendChart runs={trend} />
            <RunHistoryTable
              runs={runs}
              selected={selected}
              onToggle={toggle}
              onCompare={() => setComparing(true)}
            />
          </>
        )}
        {comparing && baseId && headId && (
          <CompareModal agentId={agentId} base={baseId} head={headId} onClose={() => setComparing(false)} />
        )}
      </div>
    </AppShell>
  );
}
