/* EvalCasesPanel — the eval cases of an agent or a skill (Agent Editor and Skill Editor "Evals" tabs):
   "N / M passing", Run all evals with live progress, New eval case, per-case Run / Edit / Delete.
   A skill's runs execute with `runAgentId` (the agent chosen in the tab). */
"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, EmptyState, Modal, Skeleton } from "@devdigest/ui";
import type { EvalCaseSummary } from "@devdigest/shared";
import { EvalCaseEditorModal } from "@/components/EvalCaseEditorModal/EvalCaseEditorModal";
import { evalErrorText } from "@/lib/evalErrors";
import { latestFinished } from "@/lib/evalFormat";
import { useDeleteEvalCase } from "@/lib/hooks/useDeleteEvalCase";
import { useEvalCaseRunStates } from "@/lib/hooks/useEvalCaseRunStates";
import { useGetOwnerEvalCases } from "@/lib/hooks/useGetOwnerEvalCases";
import { useGetOwnerEvalRuns } from "@/lib/hooks/useGetOwnerEvalRuns";
import { useRunSavedEvalCase } from "@/lib/hooks/useRunSavedEvalCase";
import { useStartOwnerEvalRun } from "@/lib/hooks/useStartOwnerEvalRun";
import type { EvalOwner } from "@/lib/queries/evalQueries";
import { EvalCaseRow } from "./EvalCaseRow";
import { passingCounts } from "./helpers";
import { s } from "./styles";

type EvalCasesPanelProps = {
  owner: EvalOwner;
  /** Agent or skill name, for the case editor's subtitle. */
  ownerName: string;
  /** Executing agent of a skill's runs (omitted → the server's default). */
  runAgentId?: string;
};

export function EvalCasesPanel({ owner, ownerName, runAgentId }: EvalCasesPanelProps) {
  const t = useTranslations("eval");
  const runsQuery = useGetOwnerEvalRuns(owner);
  const runs = runsQuery.data?.runs ?? [];
  const latest = latestFinished(runs);
  const running = runs.find((r) => r.status === "running") ?? null;
  const casesQuery = useGetOwnerEvalCases(owner, latest?.id ?? null);
  const cases = casesQuery.data ?? [];
  const startRun = useStartOwnerEvalRun();
  const runCase = useRunSavedEvalCase();
  const runStates = useEvalCaseRunStates();
  const deleteCase = useDeleteEvalCase();
  // undefined = closed, null = New eval case, string = edit that case.
  const [editingId, setEditingId] = useState<string | null | undefined>(undefined);
  const [deleting, setDeleting] = useState<EvalCaseSummary | null>(null);

  const { passed, total } = passingCounts(cases);
  const runAllDisabled = cases.length === 0 || running !== null || startRun.isPending;
  const startError = startRun.isError ? evalErrorText(startRun.error) : null;

  return (
    <section style={s.section}>
      <div style={s.head}>
        <div style={s.titleRow}>
          <h2 style={s.title}>{t("cases.title")}</h2>
          {total > 0 && (
            <Badge
              color={passed === total ? "var(--ok)" : "var(--warn)"}
              bg={passed === total ? "var(--ok-bg)" : "var(--warn-bg)"}
            >
              {t("cases.passing", { passed, total })}
            </Badge>
          )}
        </div>
        <div style={s.buttons}>
          {startError && (
            <span role="alert" style={s.error}>
              {t(`errors.${startError.key}`, { field: startError.field, message: startError.message })}
            </span>
          )}
          <Button icon="Play" disabled={runAllDisabled} onClick={() => startRun.mutate({ owner, agentId: runAgentId })}>
            {running
              ? t("cases.running", { done: running.progress.done, total: running.progress.total })
              : t("cases.runAll")}
          </Button>
          <Button kind="primary" icon="Plus" onClick={() => setEditingId(null)}>
            {t("cases.newCase")}
          </Button>
        </div>
      </div>

      {casesQuery.isPending ? (
        <div role="status" aria-label={t("cases.loading")}>
          <Skeleton height={56} />
        </div>
      ) : casesQuery.isError ? (
        <div role="alert" style={s.loadError}>
          <span style={s.error}>{t("common.loadError")}</span>
          <Button size="sm" onClick={() => casesQuery.refetch()}>
            {t("common.retry")}
          </Button>
        </div>
      ) : cases.length === 0 ? (
        <EmptyState icon="FlaskConical" title={t("cases.title")} body={t(`cases.empty.${owner.kind}`)} />
      ) : (
        <ul style={s.list}>
          {cases.map((c) => (
            <EvalCaseRow
              key={c.id}
              evalCase={c}
              run={runStates.get(c.id)}
              onRun={() => runCase.mutate({ owner, caseId: c.id, agentId: runAgentId })}
              onEdit={() => setEditingId(c.id)}
              onDelete={() => setDeleting(c)}
            />
          ))}
        </ul>
      )}

      {editingId !== undefined && (
        <EvalCaseEditorModal
          key={editingId ?? "new"}
          owner={owner}
          ownerName={ownerName}
          caseId={editingId}
          runAgentId={runAgentId}
          onClose={() => setEditingId(undefined)}
        />
      )}
      {deleting && (
        <Modal
          width={440}
          title={t("cases.deleteTitle")}
          onClose={() => setDeleting(null)}
          footer={
            <div style={s.footer}>
              <Button onClick={() => setDeleting(null)}>{t("cases.cancel")}</Button>
              <Button
                kind="danger"
                disabled={deleteCase.isPending}
                onClick={() =>
                  deleteCase.mutate({ owner, caseId: deleting.id }, { onSuccess: () => setDeleting(null) })
                }
              >
                {t("cases.deleteAction")}
              </Button>
            </div>
          }
        >
          <div style={s.confirmBody}>
            <p style={s.muted}>{t("cases.deleteConfirm", { name: deleting.name })}</p>
          </div>
        </Modal>
      )}
    </section>
  );
}
