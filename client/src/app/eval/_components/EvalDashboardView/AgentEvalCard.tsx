"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Sparkline } from "@devdigest/ui";
import type { EvalDashboard } from "@devdigest/shared";
import { formatPct, latestFinished } from "@/lib/evalFormat";
import { formatRunTime } from "./helpers";
import { s } from "./styles";

type AgentEvalCardProps = { agent: EvalDashboard["agents"][number] };

/** One agent: name (stretched link), model, last finished run and its three metrics plus a trend. */
export function AgentEvalCard({ agent }: AgentEvalCardProps) {
  const t = useTranslations("eval");
  const run = latestFinished(agent.latest ? [agent.latest] : []);
  const m = run?.metrics ?? null;
  const trend = agent.trend.map((p) => p.recall).filter((v): v is number => v != null);

  const metrics = [
    { key: "recall", label: t("common.metrics.recall"), value: m?.recall },
    { key: "precision", label: t("common.metrics.precision"), value: m?.precision },
    { key: "citation", label: t("common.metrics.citation"), value: m?.citation_pass_rate },
  ];

  return (
    <li style={s.card}>
      <div style={s.cardMain}>
        <div style={s.nameRow}>
          <Link href={`/eval/agents/${agent.id}`} style={s.name} aria-label={t("dashboard.openAgent", { agent: agent.name })}>
            {agent.name}
            <span style={s.overlay} aria-hidden="true" />
          </Link>
          <span style={s.model}>{agent.model}</span>
        </div>
        <div style={s.meta}>
          {run
            ? t("dashboard.lastRun", {
                version: run.agent_version,
                time: formatRunTime(run.started_at),
                passed: run.metrics?.passed ?? 0,
                scored: run.metrics?.scored ?? 0,
              })
            : t("dashboard.noRun")}
          {" · "}
          {t("dashboard.cases", { count: agent.cases })}
        </div>
      </div>
      {trend.length > 1 && <Sparkline data={trend} />}
      <div style={s.metrics}>
        {metrics.map((x) => (
          <div key={x.key} style={s.metric}>
            <span style={s.metricLabel}>{x.label}</span>
            <span style={s.metricValue}>{run ? formatPct(x.value) : t("common.noValue")}</span>
          </div>
        ))}
      </div>
    </li>
  );
}
