"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { CuratorResult } from "@devdigest/shared";
import { Button, IconBtn } from "@devdigest/ui";
import { ApiError } from "@/lib/api";
import { useApplyMemoryCurator } from "@/lib/hooks/useApplyMemoryCurator";
import { useToast } from "@/lib/toast";
import { ERROR_CODE } from "./constants";
import { archiveIdsFor, conflictsResolved } from "./helpers";
import { ProposalList } from "./ProposalList";
import { s } from "./styles";

type CuratorPanelProps = {
  /** The dry-run report. Nothing in it has been applied. */
  report: CuratorResult;
  onClose: () => void;
  /** Starts a new dry run (offered after a 409). */
  onRunAgain: () => void;
};

/** The dry-run report: pick proposals (and the side to archive for conflicts), then apply. */
export function CuratorPanel({ report, onClose, onRunAgain }: CuratorPanelProps) {
  const t = useTranslations("memory");
  const toast = useToast();
  const apply = useApplyMemoryCurator();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [sides, setSides] = useState<Readonly<Record<string, string>>>({});

  const toggle = (id: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const canApply = selected.size > 0 && conflictsResolved(report.proposals, selected, sides) && !apply.isPending;
  const changed = apply.error instanceof ApiError && apply.error.code === ERROR_CODE.memoryChanged;

  const submit = () =>
    apply.mutate(
      {
        proposal_ids: [...selected],
        archive_ids: archiveIdsFor(report.proposals, selected, sides),
        based_on_report_at: report.generated_at,
      },
      {
        onSuccess: (result) => {
          toast.success(t("curator.applied", { count: result.removed }));
          onClose();
        },
      },
    );

  return (
    <section style={s.curator} aria-label={t("curator.title")}>
      <div style={s.curatorHead}>
        <h2 style={s.curatorTitle}>{t("curator.title")}</h2>
        <p style={s.curatorMeta}>{t("curator.scanned", { count: report.scanned })}</p>
        <span style={{ marginLeft: "auto" }}>
          <IconBtn icon="X" label={t("curator.close")} size={26} onClick={onClose} />
        </span>
      </div>

      {report.proposals.length === 0 ? (
        <p style={s.curatorMeta}>{t("curator.empty")}</p>
      ) : (
        <>
          <p style={s.curatorMeta}>{t("curator.intro")}</p>
          <ProposalList
            proposals={report.proposals}
            selected={selected}
            sides={sides}
            onToggle={toggle}
            onPickSide={(proposalId, entryId) => setSides((prev) => ({ ...prev, [proposalId]: entryId }))}
          />
          {apply.isError && (
            <div role="alert" style={s.curatorError}>
              {changed ? t("curator.changed") : t("curator.applyError")}
            </div>
          )}
          <div style={s.curatorActions}>
            {changed ? (
              <Button kind="primary" size="sm" icon="Sparkles" onClick={onRunAgain}>
                {t("curator.runAgain")}
              </Button>
            ) : (
              <Button kind="primary" size="sm" disabled={!canApply} loading={apply.isPending} onClick={submit}>
                {apply.isPending ? t("curator.applying") : t("curator.apply", { count: selected.size })}
              </Button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
