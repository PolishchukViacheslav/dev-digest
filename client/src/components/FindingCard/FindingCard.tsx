/* FindingCard — ported from findings.jsx (createElement → TSX).
   Severity icon+label, category, file:line, confidence, markdown rationale +
   suggestion and the actions: Accept, Dismiss (they reflect persisted timestamps), Learn (a memory
   entry, only after a decision), Turn into eval case and Reply to author (a GitHub review comment).
   Shared by the PR page and the Multi-Agent Review page. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import {
  Icon,
  SeverityBadge,
  CategoryTag,
  MonoLink,
  ConfidenceNum,
  Button,
  Markdown,
  type Severity,
  type Category,
} from "@devdigest/ui";
import type { FindingRecord, FindingActionKind } from "@devdigest/shared";
import { SEV_COLOR, SEV_COLOR_FALLBACK } from "./constants";
import { lineLabel } from "./helpers";
import { githubBlobUrl } from "@/lib/github-urls";
import { EvalCasePreviewModal } from "@/components/EvalCasePreviewModal/EvalCasePreviewModal";
import { LearnDialog } from "./LearnDialog";
import { ReplyForm } from "./ReplyForm";
import { s } from "./styles";

export function FindingCard({
  f,
  focused,
  defaultExpanded,
  onAction,
  pending,
  repoFullName,
  headSha,
  prId,
  prNumber,
}: {
  f: FindingRecord;
  focused?: boolean;
  defaultExpanded?: boolean;
  onAction?: (action: FindingActionKind, reply?: string) => void;
  pending?: boolean;
  repoFullName?: string | null;
  headSha?: string | null;
  /** The PR the finding belongs to: needed for Reply to author (posts to this PR) and Learn (provenance). */
  prId?: string | null;
  /** The PR's number, when the caller knows it; Learn looks it up from `prId` otherwise. */
  prNumber?: number | null;
}) {
  const t = useTranslations("prReview");
  const tEval = useTranslations("eval.preview");
  const [evalOpen, setEvalOpen] = React.useState(false);
  const [learnOpen, setLearnOpen] = React.useState(false);
  const [replyOpen, setReplyOpen] = React.useState(false);
  const [expanded, setExpanded] = React.useState(defaultExpanded ?? false);
  const bodyId = React.useId();
  const sevColor = SEV_COLOR[f.severity] ?? SEV_COLOR_FALLBACK;
  const fileHref =
    repoFullName && headSha
      ? githubBlobUrl(repoFullName, headSha, f.file, f.start_line, f.end_line)
      : undefined;
  const accepted = !!f.accepted_at;
  const dismissed = !!f.dismissed_at;
  const muted = accepted || dismissed;

  return (
    // tabIndex -1: the j/k shortcuts move focus here, and a click on the card focuses it
    // (FindingsPanel then picks it for the a/d shortcuts) without adding a Tab stop.
    <div data-finding-id={f.id} tabIndex={-1} style={s.card(!!focused, sevColor, muted)}>
      {/* The title button is stretched over the header (.dd-stretch), so a click anywhere on it
          expands the card; the file link sits above it. */}
      <div style={s.header}>
        <div style={s.badgeWrap}>
          <SeverityBadge severity={f.severity as Severity} compact />
        </div>
        <div style={s.headerMain}>
          <div style={s.titleRow}>
            <button
              type="button"
              className="dd-stretch"
              aria-expanded={expanded}
              aria-controls={bodyId}
              onClick={() => setExpanded((e) => !e)}
              style={s.toggle}
            >
              <span style={s.title(muted, dismissed)}>{f.title}</span>
            </button>
            <CategoryTag category={f.category as Category} />
            {accepted && (
              <span style={s.acceptedTag}>
                <Icon.Check aria-hidden="true" size={12} />
                {t("finding.accepted")}
              </span>
            )}
            {dismissed && (
              <span style={s.dismissedTag}>
                <Icon.X aria-hidden="true" size={12} />
                {t("finding.dismissed")}
              </span>
            )}
          </div>
          <div style={s.metaRow}>
            {fileHref ? (
              <span style={s.raised}>
                <MonoLink href={fileHref}>
                  {f.file}:{lineLabel(f)}
                </MonoLink>
              </span>
            ) : (
              <span className="mono" style={s.location}>
                {f.file}:{lineLabel(f)}
              </span>
            )}
            <ConfidenceNum value={f.confidence} />
          </div>
        </div>
        <Icon.ChevronDown aria-hidden="true" size={16} style={s.chevron(expanded)} />
      </div>

      {expanded && (
        <div id={bodyId} style={s.body}>
          <div style={s.prose}>
            <Markdown>{f.rationale}</Markdown>
          </div>
          {f.suggestion && (
            <div style={s.suggestionWrap}>
              <div style={s.suggestionLabel}>{t("finding.suggestedFix")}</div>
              <div style={s.prose}>
                <Markdown>{f.suggestion}</Markdown>
              </div>
            </div>
          )}

          <div style={s.actions}>
            <Button
              kind="secondary"
              size="sm"
              icon="Check"
              disabled={pending}
              active={accepted}
              onClick={() => onAction?.("accept")}
            >
              {t("finding.accept")}
            </Button>
            <Button
              kind="ghost"
              size="sm"
              icon="X"
              disabled={pending}
              active={dismissed}
              onClick={() => onAction?.("dismiss")}
            >
              {t("finding.dismiss")}
            </Button>
            {/* Always shown, enabled once the team decided: a memory entry records that decision. */}
            <Button
              kind="ghost"
              size="sm"
              icon="Brain"
              disabled={!muted}
              title={muted ? undefined : t("finding.learn.disabledHint")}
              onClick={() => setLearnOpen(true)}
            >
              {t("finding.learn.action")}
            </Button>
            {muted && (
              <Button
                kind="ghost"
                size="sm"
                icon="FlaskConical"
                title={dismissed ? t("finding.evalCaseTooltipNegative") : t("finding.evalCaseTooltipPositive")}
                onClick={() => setEvalOpen(true)}
              >
                {tEval("action")}
              </Button>
            )}
            {prId && (
              <Button
                kind="ghost"
                size="sm"
                icon="MessageSquare"
                active={replyOpen}
                aria-expanded={replyOpen}
                onClick={() => setReplyOpen((o) => !o)}
              >
                {t("finding.reply.action")}
              </Button>
            )}
          </div>
          {prId && replyOpen && <ReplyForm f={f} prId={prId} onClose={() => setReplyOpen(false)} />}
        </div>
      )}
      {learnOpen && <LearnDialog f={f} prId={prId} prNumber={prNumber} onClose={() => setLearnOpen(false)} />}
      {evalOpen && <EvalCasePreviewModal findingId={f.id} onClose={() => setEvalOpen(false)} />}
    </div>
  );
}
