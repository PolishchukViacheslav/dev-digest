/* PRRow — one row in the PR list table. Ported from screen_dashboard.jsx.
   The PR title is a link stretched over the whole row (.dd-stretch): clicking anywhere on
   the row opens the PR, middle-click / Cmd-click open it in a new tab, and keyboard users
   get one Tab stop per row. The FINDINGS cell sits above the link with its own popover. */
"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Icon, Avatar, Badge, CircularScore } from "@devdigest/ui";
import type { PrMeta } from "@devdigest/shared";
import { routes } from "@/lib/routes";
import { STATUS_META } from "../../constants";
import { SIZE_COLOR } from "./constants";
import { relativeTime, sizeOf } from "./helpers";
import { s } from "./styles";
import { RunCostBadge } from "../RunCostBadge/RunCostBadge";
import { PRFindings } from "../PRFindings/PRFindings";

export function PRRow({
  pr,
  repoId,
  now,
}: {
  pr: PrMeta;
  repoId: string;
  /** Reference time (epoch ms) for the UPDATED column: when the list was fetched. */
  now: number;
}) {
  const t = useTranslations("prReview");
  const st = STATUS_META[pr.status];
  const { size, lines } = sizeOf(pr);
  return (
    <div className="dd-pr-row" style={s.row}>
      <div style={s.rowTitleCell}>
        <Icon.GitPullRequest aria-hidden="true" size={15} style={s.rowIcon(st.c)} />
        <div style={s.rowTitleWrap}>
          {/* The title text is the link's only content: e2e clicks it by text. */}
          <Link
            href={routes.pull(repoId, pr.number)}
            className="dd-stretch dd-pr-row-title"
            style={s.rowTitle}
          >
            {pr.title}
          </Link>
          <span className="mono" style={s.rowNumber}>
            #{pr.number}
          </span>
        </div>
      </div>
      <div style={s.authorCell}>
        <Avatar name={pr.author} size={18} />
        {pr.author}
      </div>
      <div>
        <Badge color={SIZE_COLOR[size]} bg="transparent" style={s.sizeBadgeBorder(SIZE_COLOR[size])}>
          {size} · {lines}
        </Badge>
      </div>
      <div style={s.scoreCell}>
        {/* A null score means the PR has never been reviewed. */}
        {pr.score != null ? (
          <CircularScore score={pr.score} size={34} stroke={3} />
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
      <div style={s.updatedCell}>{relativeTime(pr.updated_at, now)}</div>
    </div>
  );
}
