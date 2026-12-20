/* EvalsTab — agent editor "Evals" tab: metric tiles of the latest finished run, then the agent's eval
   cases (shared panel: Run all evals, New eval case, per-case run / edit / delete). Full history lives
   on /eval/agents/[id]. */
"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { EvalCasesPanel } from "@/components/EvalCasesPanel/EvalCasesPanel";
import { EvalMetricTiles } from "@/components/EvalMetricTiles/EvalMetricTiles";
import { latestFinished, previousFinished } from "@/lib/evalFormat";
import { useAgent } from "@/lib/hooks/agents";
import { useGetEvalRuns } from "@/lib/hooks/useGetEvalRuns";
import { agentOwner } from "@/lib/queries/evalQueries";
import { s } from "./styles";

export function EvalsTab({ agentId }: { agentId: string }) {
  const t = useTranslations("eval");
  // Already cached by the Agent Editor; only the name is needed here (case editor subtitle).
  const agent = useAgent(agentId);
  const runsQuery = useGetEvalRuns(agentId);
  const runs = runsQuery.data?.runs ?? [];
  const latest = latestFinished(runs);
  const previous = previousFinished(runs);

  return (
    <div style={s.wrap}>
      <section>
        <div style={s.head}>
          <div>
            <h2 style={s.title}>{t("evalsTab.metricsTitle")}</h2>
            <p style={s.subtitle}>{t("evalsTab.metricsSubtitle")}</p>
          </div>
          <Link href={`/eval/agents/${agentId}`} style={s.link}>
            {t("evalsTab.viewDashboard")}
          </Link>
        </div>
        <EvalMetricTiles latest={latest} previous={previous} variant="tab" />
        {!latest && <p style={s.muted}>{t("evalsTab.noFinishedRun")}</p>}
      </section>

      <EvalCasesPanel owner={agentOwner(agentId)} ownerName={agent.data?.name ?? ""} />
    </div>
  );
}
