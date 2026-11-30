"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SectionLabel, Button, Icon } from "@devdigest/ui";
import type { DiffCommentApi } from "@/components/DiffViewer/comments";
import { DiffViewer } from "@/components/DiffViewer/DiffViewer";
import type { DiffFindingsApi } from "@/components/DiffViewer/findings";
import { useGetPrComments } from "@/lib/hooks/useGetPrComments";
import { useCreatePrComment } from "@/lib/hooks/useCreatePrComment";
import { useGetPrReviews } from "@/lib/hooks/useGetPrReviews";
import { useFindingAction } from "@/lib/hooks/useFindingAction";
import { useGetSmartDiff } from "@/lib/hooks/useGetSmartDiff";
import type { PrFile, Severity, SmartDiffRole } from "@devdigest/shared";
import { FindingCard } from "../FindingCard/FindingCard";
import { COLLAPSED_BY_DEFAULT } from "./constants";
import { findingsByFile, groupFilesBySmartDiff } from "./helpers";
import { s } from "./styles";

interface DiffTabProps {
  prId: string;
  filesCount: number;
  files: PrFile[];
  /** Inline commenting is offered only on open PRs (GitHub rejects otherwise). */
  canComment?: boolean;
}

type Order = "smart" | "original";

export function DiffTab({ prId, filesCount, files, canComment }: DiffTabProps) {
  const t = useTranslations("prReview");
  const { data: comments } = useGetPrComments(prId);
  const create = useCreatePrComment();
  // Same cached query as the Agent runs tab — no extra request, no model call.
  const { data: reviews } = useGetPrReviews(prId);
  // Group membership and order come from the server; until it answers (or if it fails)
  // the same rules run locally, so the tab never blanks.
  const { data: smartDiff } = useGetSmartDiff(prId);
  const action = useFindingAction();
  // One toggle for GitHub comment threads AND finding cards. Until the user picks, it
  // follows the data: shown when the PR has findings, hidden (clean diff) otherwise.
  const [annotationsOverride, setAnnotationsOverride] = React.useState<boolean | null>(null);
  const [order, setOrder] = React.useState<Order>("smart");
  const [groupOpen, setGroupOpen] = React.useState<Partial<Record<SmartDiffRole, boolean>>>({});

  const commentCount = comments?.length ?? 0;
  const byFile = React.useMemo(() => findingsByFile(reviews), [reviews]);
  const hasFindings = byFile.size > 0;
  const showAnnotations = annotationsOverride ?? hasFindings;
  const groups = React.useMemo(() => groupFilesBySmartDiff(files, smartDiff), [files, smartDiff]);
  const reviewed = (reviews?.length ?? 0) > 0;
  const additions = files.reduce((n, f) => n + (f.additions ?? 0), 0);
  const deletions = files.reduce((n, f) => n + (f.deletions ?? 0), 0);

  const commenting: DiffCommentApi = {
    comments: comments ?? [],
    canComment: !!canComment,
    showComments: showAnnotations,
    posting: create.isPending,
    // A failure is reported once, by the global mutation error toast; the rejection
    // reaches InlineComposer, which keeps the draft open.
    onSubmit: async (input) => {
      const res = await create.mutateAsync({ prId, ...input });
      setAnnotationsOverride(true); // a just-posted comment shouldn't stay hidden
      return res;
    },
  };

  const lineLabel: Record<Severity, string> = {
    CRITICAL: t("smartDiff.lineLabel.CRITICAL"),
    WARNING: t("smartDiff.lineLabel.WARNING"),
    SUGGESTION: t("smartDiff.lineLabel.SUGGESTION"),
  };
  const findings: DiffFindingsApi = {
    byFile,
    show: showAnnotations,
    render: (f) => (
      <FindingCard
        f={f}
        defaultExpanded
        pending={action.isPending}
        onAction={(act) => action.mutate({ findingId: f.id, action: act, prId })}
      />
    ),
    severityLabel: (severity) => lineLabel[severity],
  };

  // Name what the toggle actually hides on this PR.
  let annotationsLabel: string;
  if (hasFindings && commentCount > 0) {
    annotationsLabel = showAnnotations ? t("smartDiff.hideAnnotations") : t("smartDiff.showAnnotations");
  } else if (hasFindings) {
    annotationsLabel = showAnnotations ? t("smartDiff.hideFindings") : t("smartDiff.showFindings");
  } else {
    annotationsLabel = showAnnotations
      ? t("smartDiff.hideComments", { count: commentCount })
      : t("smartDiff.showComments", { count: commentCount });
  }

  const label: Record<SmartDiffRole, string> = {
    core: t("smartDiff.coreLabel"),
    tests: t("smartDiff.testsLabel"),
    wiring: t("smartDiff.wiringLabel"),
    docs: t("smartDiff.docsLabel"),
    boilerplate: t("smartDiff.boilerplateLabel"),
  };
  const desc: Record<SmartDiffRole, string> = {
    core: t("smartDiff.coreDesc"),
    tests: t("smartDiff.testsDesc"),
    wiring: t("smartDiff.wiringDesc"),
    docs: t("smartDiff.docsDesc"),
    boilerplate: t("smartDiff.boilerplateDesc"),
  };

  const toggleBtn = (value: Order, text: string) => (
    <button
      type="button"
      aria-pressed={order === value}
      onClick={() => setOrder(value)}
      style={s.orderBtn(order === value)}
    >
      {text}
    </button>
  );

  return (
    <section>
      <SectionLabel
        icon="Code"
        right={
          (hasFindings || commentCount > 0) && (
            <Button
              kind="ghost"
              size="sm"
              icon={showAnnotations ? "EyeOff" : "Eye"}
              onClick={() => setAnnotationsOverride(!showAnnotations)}
            >
              {annotationsLabel}
            </Button>
          )
        }
      >
        {t("smartDiff.eyebrow")}
      </SectionLabel>

      <div style={s.toolbar}>
        <span style={s.summary}>
          {t("smartDiff.summary", { count: filesCount })} ·{" "}
          <span className="mono" style={s.additions}>
            +{additions}
          </span>{" "}
          <span className="mono" style={s.deletions}>
            −{deletions}
          </span>
        </span>
        <fieldset aria-label={t("smartDiff.groupedByRole")} style={s.orderToggle}>
          {toggleBtn("smart", t("smartDiff.smartOrder"))}
          {toggleBtn("original", t("smartDiff.originalOrder"))}
        </fieldset>
      </div>

      {order === "original" ? (
        <DiffViewer files={files} commenting={commenting} findings={findings} />
      ) : (
        <div style={s.groups}>
          {!reviewed && <div style={s.note}>{t("smartDiff.noReviewYet")}</div>}
          {groups.map(({ role, files: groupFilesList }) => {
            const withFindings = groupFilesList.filter((f) => (byFile.get(f.path)?.length ?? 0) > 0).length;
            const open =
              groupOpen[role] ??
              (groupFilesList.length > 0 && (!COLLAPSED_BY_DEFAULT.has(role) || withFindings > 0));
            return (
              <div key={role}>
                <button
                  type="button"
                  aria-expanded={open}
                  disabled={groupFilesList.length === 0}
                  onClick={() => setGroupOpen((g) => ({ ...g, [role]: !open }))}
                  style={s.groupHeader(groupFilesList.length > 0)}
                >
                  <Icon.ChevronRight aria-hidden="true" size={13} style={s.groupChevron(open)} />
                  <span aria-hidden="true" style={s.roleSwatch(role)} />
                  <span style={s.groupLabel}>{label[role]}</span>
                  <span style={s.groupDesc}>{desc[role]}</span>
                  {withFindings > 0 && (
                    <span
                      title={t("smartDiff.filesWithFindings", { count: withFindings })}
                      style={s.groupFindings}
                    >
                      ● {withFindings}
                    </span>
                  )}
                  <span style={s.groupCount}>
                    {t("smartDiff.filesCount", { count: groupFilesList.length })}
                  </span>
                </button>
                {open && (
                  <div style={s.groupBody}>
                    <DiffViewer files={groupFilesList} commenting={commenting} findings={findings} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
