"use client";

import { useTranslations } from "next-intl";
import { Badge, Icon, CircularScore } from "@devdigest/ui";
import type { RunSummary, PrCommit, FindingRecord } from "@devdigest/shared";
import { toEpochMs } from "../../../helpers";
import { RunCostBadge } from "../../../_components/RunCostBadge/RunCostBadge";
import { shortSha } from "../../helpers";
import { RunFindingsPopover } from "./_components/RunFindingsPopover/RunFindingsPopover";
import { OUTCOME } from "./constants";
import { outcomeOf } from "./helpers";
import { s } from "./styles";

/**
 * PR timeline — every agent run interleaved with the PR's commits, newest-first
 * and DB-backed so it survives reload. Showing commits between runs makes it
 * clear which commit each review ran against. Failed runs show their error
 * inline; clicking a run row opens its trace. The badge shows the run's outcome
 * (see outcomeOf).
 */

type TimelineItem =
  | { kind: "run"; ts: number; run: RunSummary }
  | { kind: "commit"; ts: number; commit: PrCommit };

export function RunHistory({
  runs,
  commits = [],
  onOpenTrace,
  onGoToReview,
  onDelete,
  findingsByRun,
}: {
  runs: RunSummary[];
  commits?: PrCommit[];
  /** Findings per run_id (from the already-loaded reviews). When a settled run has
   *  findings here, the row shows severity icons + a findings popover instead of
   *  the plain "N finding(s)" text. */
  findingsByRun?: Record<string, FindingRecord[]>;
  /** Open the trace + log drawer for a run (the logs icon). */
  onOpenTrace: (runId: string) => void;
  /** Jump to this run's inline review accordion below (clicking the agent name). */
  onGoToReview?: (runId: string) => void;
  onDelete?: (runId: string) => void;
}) {
  const t = useTranslations("prReview");
  if (runs.length === 0 && commits.length === 0) return null;

  const items: TimelineItem[] = [
    ...runs.map((run) => ({ kind: "run" as const, ts: toEpochMs(run.ran_at), run })),
    ...commits.map((commit) => ({
      kind: "commit" as const,
      ts: toEpochMs(commit.committed_at),
      commit,
    })),
  ].sort((a, b) => b.ts - a.ts);

  return (
    <div style={s.list}>
      {items.map((item) => {
        if (item.kind === "commit") {
          const c = item.commit;
          return (
            <div key={`commit:${c.sha}`} style={s.commitRow}>
              <Icon.GitCommit size={15} style={s.commitIcon} />
              <span className="mono" style={s.commitSha}>
                {shortSha(c.sha)}
              </span>
              <span style={s.commitMessage} title={c.message}>
                {c.message.split("\n")[0]}
              </span>
              <span style={s.commitMeta}>{c.author}</span>
              {c.committed_at && (
                <span style={s.commitMeta}>
                  {new Date(c.committed_at).toLocaleTimeString()}
                </span>
              )}
            </div>
          );
        }

        const r = item.run;
        const outcome = outcomeOf(r);
        const o = OUTCOME[outcome];
        const settled = r.status === "done";
        const runFindings = findingsByRun?.[r.run_id] ?? [];
        return (
          <div key={`run:${r.run_id}`} style={s.runRow}>
            <Badge color={o.color} bg={o.bg} icon={o.icon}>
              {t(`runStatus.${outcome}`)}
            </Badge>
            {settled && r.score != null && <CircularScore score={r.score} size={30} stroke={3} />}
            <div style={s.runMain}>
              <div style={s.runTitle}>
                <button
                  type="button"
                  onClick={() => onGoToReview?.(r.run_id)}
                  title={t("timeline.goToReview")}
                  style={s.agentBtn(!!onGoToReview)}
                >
                  {r.agent_name ?? "Agent"}
                </button>{" "}
                <span className="mono" style={s.model}>
                  {r.provider}/{r.model}
                </span>
              </div>
              {r.status === "failed" && r.error && (
                <div style={s.error} title={r.error}>
                  {r.error}
                </div>
              )}
              {settled && runFindings.length > 0 && (
                <RunFindingsPopover
                  findings={runFindings}
                  onSelect={onGoToReview ? () => onGoToReview(r.run_id) : undefined}
                />
              )}
              {settled && runFindings.length === 0 && (
                <div style={s.counts}>
                  {t("runStatus.findings", { count: r.findings_count ?? 0 })}
                  {(r.blockers ?? 0) > 0 ? t("runStatus.blockers", { count: r.blockers ?? 0 }) : ""}
                </div>
              )}
            </div>
            <div style={s.runMeta}>
              {r.ran_at && <span>{new Date(r.ran_at).toLocaleTimeString()}</span>}
              {settled && (
                <RunCostBadge
                  costUsd={r.cost_usd}
                  tokensIn={r.tokens_in}
                  tokensOut={r.tokens_out}
                  variant="detailed"
                />
              )}
            </div>
            <button
              type="button"
              title={t("timeline.openTrace")}
              aria-label={t("timeline.openTrace")}
              onClick={() => onOpenTrace(r.run_id)}
              style={s.traceBtn}
            >
              <Icon.FileText size={13} />
            </button>
            {onDelete && r.status !== "running" && (
              <button
                type="button"
                aria-label={t("timeline.deleteRun")}
                title={t("timeline.deleteRun")}
                onClick={() => onDelete(r.run_id)}
                style={s.deleteBtn}
              >
                <Icon.Trash size={13} />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
