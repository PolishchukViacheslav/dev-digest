/* EvalsTab — agent editor "Evals" tab: metric tiles of the latest finished run, the agent's eval cases
   with their last outcome, Run evals, edit and delete. Full history lives on /eval/agents/[id]. */
"use client";

import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button, EmptyState, Modal, Skeleton } from "@devdigest/ui";
import type { EvalCaseSummary } from "@devdigest/shared";
import { EvalMetricTiles } from "@/components/EvalMetricTiles/EvalMetricTiles";
import { latestFinished, previousFinished } from "@/lib/evalFormat";
import { useDeleteEvalCase } from "@/lib/hooks/useDeleteEvalCase";
import { useGetEvalCases } from "@/lib/hooks/useGetEvalCases";
import { useGetEvalRuns } from "@/lib/hooks/useGetEvalRuns";
import { useStartEvalRun } from "@/lib/hooks/useStartEvalRun";
import { CaseRow } from "./CaseRow";
import { EditCaseModal } from "./EditCaseModal";
import { passingCounts, runErrorKey } from "./helpers";
import { s } from "./styles";

export function EvalsTab({ agentId }: { agentId: string }) {
  const t = useTranslations("eval");
  const runsQuery = useGetEvalRuns(agentId);
  const runs = runsQuery.data?.runs ?? [];
  const latest = latestFinished(runs);
  const previous = previousFinished(runs);
  const running = runs.find((r) => r.status === "running") ?? null;
  const casesQuery = useGetEvalCases(agentId, latest?.id ?? null);
  const cases = casesQuery.data ?? [];
  const startRun = useStartEvalRun();
  const deleteCase = useDeleteEvalCase();
  const [editing, setEditing] = useState<EvalCaseSummary | null>(null);
  const [deleting, setDeleting] = useState<EvalCaseSummary | null>(null);
  const { passed, total } = passingCounts(cases);
  const runDisabled = cases.length === 0 || running !== null || startRun.isPending;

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

      <section>
        <div style={s.casesHead}>
          <div style={s.casesTitle}>
            <h2 style={s.title}>{t("evalsTab.casesHeading")}</h2>
            {total > 0 && <span style={s.muted}>{t("evalsTab.passing", { passed, total })}</span>}
          </div>
          <div style={s.runBox}>
            {startRun.isError && (
              <span role="alert" style={s.error}>
                {t(`evalsTab.runError.${runErrorKey(startRun.error)}`)}
              </span>
            )}
            <Button kind="primary" icon="Play" disabled={runDisabled} onClick={() => startRun.mutate(agentId)}>
              {running
                ? t("evalsTab.running", { done: running.progress.done, total: running.progress.total })
                : t("evalsTab.runEvals")}
            </Button>
          </div>
        </div>

        {casesQuery.isPending ? (
          <div role="status" aria-label={t("evalsTab.loadingCases")}>
            <Skeleton height={52} />
          </div>
        ) : casesQuery.isError ? (
          <div role="alert" style={s.runBox}>
            <span style={s.error}>{t("common.loadError")}</span>
            <Button size="sm" onClick={() => casesQuery.refetch()}>
              {t("common.retry")}
            </Button>
          </div>
        ) : cases.length === 0 ? (
          <EmptyState icon="FlaskConical" title={t("evalsTab.casesHeading")} body={t("evalsTab.empty")} />
        ) : (
          <ul style={s.list}>
            {cases.map((c) => (
              <CaseRow key={c.id} evalCase={c} onEdit={() => setEditing(c)} onDelete={() => setDeleting(c)} />
            ))}
          </ul>
        )}
      </section>

      {editing && <EditCaseModal key={editing.id} agentId={agentId} evalCase={editing} onClose={() => setEditing(null)} />}
      {deleting && (
        <Modal
          width={440}
          title={t("evalsTab.deleteTitle")}
          onClose={() => setDeleting(null)}
          footer={
            <div style={s.footer}>
              <Button onClick={() => setDeleting(null)}>{t("evalsTab.cancel")}</Button>
              <Button
                kind="danger"
                onClick={() =>
                  deleteCase.mutate({ agentId, caseId: deleting.id }, { onSuccess: () => setDeleting(null) })
                }
              >
                {t("evalsTab.deleteAction")}
              </Button>
            </div>
          }
        >
          <p>{t("evalsTab.deleteConfirm", { name: deleting.name })}</p>
        </Modal>
      )}
    </div>
  );
}
