"use client";

import { useCallback } from "react";
import { useTranslations } from "next-intl";
import { Icon, Avatar, Badge, Button, ButtonLink, Tabs } from "@devdigest/ui";
import type { PrDetail } from "@devdigest/shared";
import { STATUS_META } from "../../../constants";
import type { PrTab } from "../../constants";
import { toPrTab } from "../../helpers";
import { RunReviewDropdown } from "../RunReviewDropdown/RunReviewDropdown";
import { s } from "./styles";

interface PrDetailHeaderProps {
  pr: PrDetail;
  prId: string | null;
  tab: PrTab;
  findingsCount: number;
  /** github.com PR URL; null when the repo's full_name isn't known yet. */
  githubUrl?: string | null;
  onSetTab: (tab: PrTab) => void;
  onRunStart: () => void;
}

export function PrDetailHeader({
  pr,
  prId,
  tab,
  findingsCount,
  githubUrl,
  onSetTab,
  onRunStart,
}: PrDetailHeaderProps) {
  const t = useTranslations("prReview");
  const handleRunStart = useCallback(() => {
    onRunStart();
  }, [onRunStart]);

  // Same colour and label as the PR list's status column.
  const status = STATUS_META[pr.status];

  return (
    <div style={s.root}>
      <div style={s.titleRow}>
        <div style={s.titleCol}>
          <h1 style={s.h1}>
            <span className="mono" style={s.prNumber}>
              #{pr.number}
            </span>
            {pr.title}
          </h1>
          <div style={s.meta}>
            <span style={s.authorChip}>
              <Avatar name={pr.author} size={17} />
              {pr.author}
            </span>
            <span style={s.branchChip}>
              <Icon.GitBranch size={13} style={s.branchIcon} />
              <span className="mono" style={s.branchMono}>
                {pr.branch}
              </span>
              <Icon.ArrowRight size={11} />
              <span className="mono" style={s.branchMono}>
                {pr.base}
              </span>
            </span>
            <span className="mono tnum">
              <span style={s.additions}>+{pr.additions}</span> <span style={s.deletions}>−{pr.deletions}</span>
            </span>
            <Badge dot bg="transparent" color={status.c}>
              {t(`list.status.${status.labelKey}`)}
            </Badge>
          </div>
        </div>
        <div style={s.actions}>
          {githubUrl ? (
            <ButtonLink
              href={githubUrl}
              target="_blank"
              rel="noopener noreferrer"
              kind="ghost"
              size="sm"
              icon="ExternalLink"
            >
              View on GitHub
            </ButtonLink>
          ) : (
            // The repo's owner/name isn't loaded yet, so there is no URL to link to.
            <Button kind="ghost" size="sm" icon="ExternalLink" disabled>
              View on GitHub
            </Button>
          )}
          {prId && (
            <RunReviewDropdown
              prId={prId}
              warnMerged={pr.status === "merged" || pr.status === "closed"}
              onRunStart={handleRunStart}
            />
          )}
        </div>
      </div>
      {(pr.status === "merged" || pr.status === "closed") && (
        <div style={s.staleBanner}>
          <Icon.AlertTriangle size={13} style={s.staleIcon} />
          <span>
            This PR is already {pr.status} — running a review is informational and won't affect the
            merged code.
          </span>
        </div>
      )}
      <Tabs
        value={tab}
        onChange={(key) => onSetTab(toPrTab(key))}
        pad="0"
        tabs={[
          { key: "overview", label: "Overview", icon: "FileText" },
          { key: "findings", label: "Agent runs", icon: "AlertOctagon", count: findingsCount || undefined },
          { key: "diff", label: "Files changed", icon: "Code", count: pr.files_count },
        ]}
      />
    </div>
  );
}
