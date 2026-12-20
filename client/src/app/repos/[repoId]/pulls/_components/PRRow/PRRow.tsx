/* PRRow — one row in the PR list table. Ported from screen_dashboard.jsx.
   The PR title is a link stretched over the whole row (.dd-stretch): clicking anywhere on
   the row opens the PR, middle-click / Cmd-click open it in a new tab, and keyboard users
   get one Tab stop per row. The FINDINGS cell sits above the link with its own popover. */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Icon, Avatar, Badge, CircularScore } from "@devdigest/ui";
import { AgentPicker } from "@/components/AgentPicker/AgentPicker";
import { useStartMultiAgentRun } from "@/lib/hooks/useStartMultiAgentRun";
import { notify } from "@/lib/toast";
import type { PrMeta } from "@/lib/types";
import { SIZE_COLOR, STATUS_META } from "../../constants";
import { relativeTime, sizeOf } from "../../helpers";
import { s } from "../../styles";
import { RunCostBadge } from "../RunCostBadge";
import { PRFindings } from "../PRFindings";

export function PRRow({ pr, repoId }: { pr: PrMeta; repoId: string }) {
  const t = useTranslations("prReview");
  // The fallback guards an unknown status from the API (responses are not validated at runtime yet).
  const st = STATUS_META[pr.status] ?? STATUS_META.needs_review;
  const { size, lines } = sizeOf(pr);
  const reviewed = pr.score != null; // null score ⇒ PR has never been reviewed
  const start = useStartMultiAgentRun();
  const [hovered, setHovered] = React.useState(false);
  // The row never opened the PR, so its files may not be synced yet: sync first, then run.
  const prId = pr.id;
  const runAgents = (agentIds: string[]) => {
    if (!prId) return;
    start.mutate(
      { prId, agentIds, syncFirst: true },
      {
        onSuccess: (res) =>
          notify.success(
            t("runReview.started", { count: res.runs.length || agentIds.length, number: pr.number }),
            res.multi_run_id
              ? { action: { label: t("runReview.open"), href: `/multi-agent?run=${res.multi_run_id}` } }
              : undefined,
          ),
      },
    );
  };
  return (
    <div
      className="dd-pr-row"
      style={s.row}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
    >
      <div style={s.rowTitleCell}>
        <Icon.GitPullRequest aria-hidden="true" size={15} style={s.rowIcon(st.c)} />
        <div style={s.rowTitleWrap}>
          {/* The title text is the link's only content: e2e clicks it by text. */}
          <Link
            href={`/repos/${repoId}/pulls/${pr.number}`}
            className="dd-stretch dd-pr-row-title"
            style={s.rowTitle}
          >
            {pr.title}
          </Link>
          <span className="mono" style={s.rowNumber}>
            #{pr.number}
          </span>
        </div>
        {prId && (
          <div style={s.rowPickerSlot}>
            <AgentPicker
              kind="ghost"
              size="sm"
              pending={start.isPending}
              triggerLabel={t("runReview.rowTrigger")}
              triggerStyle={s.rowPickerTrigger(hovered)}
              onConfirm={runAgents}
            />
          </div>
        )}
      </div>
      <div style={s.authorCell}>
        <Avatar name={pr.author} size={18} />
        {pr.author}
      </div>
      <div>
        <Badge
          color={SIZE_COLOR[size]}
          bg="transparent"
          style={s.sizeBadgeBorder(SIZE_COLOR[size]!)}
        >
          {size} · {lines}
        </Badge>
      </div>
      <div style={s.scoreCell}>
        {reviewed ? (
          <CircularScore score={pr.score!} size={34} stroke={3} />
        ) : (
          <span style={s.muted}>—</span>
        )}
      </div>
      <div style={s.findingsCell}>
        <PRFindings pr={pr} repoId={repoId} />
      </div>
      <div>
        <Badge dot color={st.c} bg="transparent">
          {t(`list.status.${st.labelKey}`)}
        </Badge>
      </div>
      <div>
        <RunCostBadge costUsd={pr.cost_usd} variant="compact" />
      </div>
      <div style={s.updatedCell}>{relativeTime(pr.updated_at)}</div>
    </div>
  );
}
