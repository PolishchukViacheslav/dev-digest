"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SectionLabel, Button, Icon } from "@devdigest/ui";
import { DiffViewer, type DiffCommentApi, type DiffFindingsApi } from "@/components/diff-viewer";
import {
  usePrComments,
  useCreatePrComment,
  usePrReviews,
  useFindingAction,
} from "@/lib/hooks/reviews";
import type { PrFile } from "@devdigest/shared";
import { FindingCard } from "../FindingCard";
import { COLLAPSED_BY_DEFAULT, ROLE_COLOR, type SmartDiffRole } from "./constants";
import { findingsByFile, groupFiles } from "./helpers";

interface DiffTabProps {
  prId: string | null;
  filesCount: number;
  files: PrFile[];
  /** Inline commenting is offered only on open PRs (GitHub rejects otherwise). */
  canComment?: boolean;
}

type Order = "smart" | "original";

export function DiffTab({ prId, filesCount, files, canComment }: DiffTabProps) {
  const t = useTranslations("prReview");
  const { data: comments } = usePrComments(prId);
  const create = useCreatePrComment(prId);
  // Same cached query as the Agent runs tab — no extra request, no model call.
  const { data: reviews } = usePrReviews(prId);
  const action = useFindingAction();
  // Comments start hidden so the diff is clean by default — toggle to reveal.
  const [showComments, setShowComments] = React.useState(false);
  const [showFindings, setShowFindings] = React.useState(true);
  const [order, setOrder] = React.useState<Order>("smart");
  const [groupOpen, setGroupOpen] = React.useState<Partial<Record<SmartDiffRole, boolean>>>({});

  const commentCount = comments?.length ?? 0;
  const byFile = React.useMemo(() => findingsByFile(reviews), [reviews]);
  const groups = React.useMemo(() => groupFiles(files), [files]);
  const reviewed = (reviews?.length ?? 0) > 0;
  const additions = files.reduce((n, f) => n + (f.additions ?? 0), 0);
  const deletions = files.reduce((n, f) => n + (f.deletions ?? 0), 0);

  const commenting: DiffCommentApi = {
    comments: comments ?? [],
    canComment: !!canComment && !!prId,
    showComments,
    posting: create.isPending,
    // A failure is reported once, by the global mutation error toast; the rejection
    // reaches InlineComposer, which keeps the draft open.
    onSubmit: async (input) => {
      const res = await create.mutateAsync(input);
      setShowComments(true); // a just-posted comment shouldn't stay hidden
      return res;
    },
  };

  const findings: DiffFindingsApi = {
    byFile,
    show: showFindings,
    render: (f) => (
      <FindingCard
        f={f}
        defaultExpanded
        pending={action.isPending}
        onAction={(act) => action.mutate({ findingId: f.id, action: act, prId: prId ?? undefined })}
      />
    ),
  };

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
      style={{
        padding: "4px 12px",
        fontSize: 12,
        borderRadius: 6,
        border: 0,
        cursor: "pointer",
        background: order === value ? "var(--bg-elevated, #2a2a2a)" : "transparent",
        color: order === value ? "var(--text)" : "var(--text-muted)",
        fontWeight: order === value ? 600 : 400,
      }}
    >
      {text}
    </button>
  );

  return (
    <section>
      <SectionLabel
        icon="Code"
        right={
          <span style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
            {byFile.size > 0 && (
              <Button
                kind="ghost"
                size="sm"
                icon={showFindings ? "EyeOff" : "Eye"}
                onClick={() => setShowFindings((v) => !v)}
              >
                {showFindings ? t("smartDiff.hideFindings") : t("smartDiff.showFindings")}
              </Button>
            )}
            {commentCount > 0 && (
              <Button
                kind="ghost"
                size="sm"
                icon={showComments ? "EyeOff" : "Eye"}
                onClick={() => setShowComments((v) => !v)}
              >
                {showComments ? "Hide comments" : "Show comments"} ({commentCount})
              </Button>
            )}
          </span>
        }
      >
        {t("smartDiff.eyebrow")}
      </SectionLabel>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          margin: "4px 0 12px",
        }}
      >
        <span style={{ fontSize: 13 }}>
          {t("smartDiff.summary", { count: filesCount })} ·{" "}
          <span className="mono" style={{ color: "var(--success, #3fb950)" }}>
            +{additions}
          </span>{" "}
          <span className="mono" style={{ color: "var(--danger, #f85149)" }}>
            −{deletions}
          </span>
        </span>
        <div
          role="group"
          aria-label={t("smartDiff.groupedByRole")}
          style={{
            display: "inline-flex",
            gap: 2,
            padding: 2,
            border: "1px solid var(--border)",
            borderRadius: 8,
          }}
        >
          {toggleBtn("smart", t("smartDiff.smartOrder"))}
          {toggleBtn("original", t("smartDiff.originalOrder"))}
        </div>
      </div>

      {order === "original" ? (
        <DiffViewer files={files} commenting={commenting} findings={findings} />
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {!reviewed && (
            <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{t("smartDiff.noReviewYet")}</div>
          )}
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
                  style={{
                    position: "sticky",
                    top: 0,
                    zIndex: 3,
                    width: "100%",
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "10px 12px",
                    background: "var(--bg, #0d0d0d)",
                    border: 0,
                    borderBottom: "1px solid var(--border)",
                    color: "var(--text)",
                    cursor: groupFilesList.length === 0 ? "default" : "pointer",
                    textAlign: "left",
                  }}
                >
                  <Icon.ChevronRight
                    aria-hidden="true"
                    size={13}
                    style={{ transform: open ? "rotate(90deg)" : undefined, transition: "transform .15s" }}
                  />
                  <span
                    aria-hidden="true"
                    style={{ width: 9, height: 9, borderRadius: 2, background: ROLE_COLOR[role] }}
                  />
                  <span style={{ fontWeight: 600, fontSize: 14 }}>{label[role]}</span>
                  <span style={{ fontSize: 12, color: "var(--text-muted)", flex: 1 }}>{desc[role]}</span>
                  {withFindings > 0 && (
                    <span
                      title={t("smartDiff.filesWithFindings", { count: withFindings })}
                      style={{ fontSize: 12, color: "var(--danger, #f85149)", fontWeight: 600 }}
                    >
                      ● {withFindings}
                    </span>
                  )}
                  <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
                    {t("smartDiff.filesCount", { count: groupFilesList.length })}
                  </span>
                </button>
                {open && (
                  <div style={{ paddingTop: 8 }}>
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
