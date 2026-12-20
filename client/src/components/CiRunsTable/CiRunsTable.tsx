"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import type { CiRun } from "@devdigest/shared";
import { Badge, Icon, SEV } from "@devdigest/ui";
import { traceHref } from "@/lib/traceLink";
import { CI_RUN_STATUS_TONE, FINDING_SEVERITIES } from "./constants";
import { formatCiCost, formatDurationS, formatRunTimestamp, safeActionsUrl } from "./helpers";
import { s } from "./styles";

type CiRunsTableProps = {
  runs: CiRun[];
  /** The Agent column; an agent's own CI tab hides it (every row is that agent). */
  showAgent?: boolean;
};

const NO_VALUE = "—";

/** CI runs, newest first: timestamp, repository + PR, agent, source, duration, findings, cost,
 *  status (with the verdict as a second line), and links to the run trace and the GitHub Actions run (CI-AC20). */
export function CiRunsTable({ runs, showAgent = true }: CiRunsTableProps) {
  const t = useTranslations("ci");
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const search = searchParams?.toString() ?? "";

  return (
    <div style={s.frame}>
      <table style={s.table}>
        <caption className="dd-sr-only">{t("runs.table.caption")}</caption>
        <thead>
          <tr>
            <th scope="col" style={s.th}>
              {t("runs.table.timestamp")}
            </th>
            <th scope="col" style={s.th}>
              {t("runs.table.pullRequest")}
            </th>
            {showAgent && (
              <th scope="col" style={s.th}>
                {t("runs.table.agent")}
              </th>
            )}
            <th scope="col" style={s.th}>
              {t("runs.table.source")}
            </th>
            <th scope="col" style={s.th}>
              {t("runs.table.duration")}
            </th>
            <th scope="col" style={s.th}>
              {t("runs.table.findings")}
            </th>
            <th scope="col" style={s.th}>
              {t("runs.table.cost")}
            </th>
            <th scope="col" style={s.th}>
              {t("runs.table.status")}
            </th>
            <th scope="col" style={s.th}>
              <span className="dd-sr-only">{t("runs.table.links")}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {runs.map((run) => (
            <CiRunRow
              key={run.id}
              run={run}
              showAgent={showAgent}
              traceTo={traceHref(pathname ?? "", search, run.run_id)}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CiRunRow({ run, showAgent, traceTo }: { run: CiRun; showAgent: boolean; traceTo: string }) {
  const t = useTranslations("ci");
  const tone = CI_RUN_STATUS_TONE[run.status];
  const duration = formatDurationS(run.duration_s);
  const cost = formatCiCost(run.cost_usd);
  const actionsUrl = safeActionsUrl(run.actions_run_url);
  const findings = FINDING_SEVERITIES.filter((f) => run.findings[f.key] > 0);

  return (
    <tr>
      <td style={s.td}>
        <time className="mono" dateTime={run.ran_at} style={s.timestamp}>
          {formatRunTimestamp(run.ran_at)}
        </time>
      </td>
      <td style={s.tdFlex}>
        <div style={s.prCell}>
          <span className="mono" style={s.prRepo} title={run.repo}>
            {run.repo}
          </span>
          <span style={s.prLine} title={`#${run.pr_number} ${run.pr_title}`}>
            <span className="mono" style={s.prNumber}>
              #{run.pr_number}
            </span>
            <span style={s.prTitle}>
              {run.pr_title}
            </span>
          </span>
        </div>
      </td>
      {showAgent && (
        <td style={s.td}>
          <span style={s.agent} title={run.agent_name}>
            <Icon.Cpu aria-hidden="true" size={13} style={s.agentIcon} />
            <span style={s.agentName}>{run.agent_name}</span>
          </span>
        </td>
      )}
      <td style={s.td}>
        <span style={s.nowrap}>
          <Badge icon="Workflow">{t(`common.targets.${run.source}`)}</Badge>
        </span>
      </td>
      <td style={s.td}>
        <span className="tnum" style={duration ? s.num : s.muted}>
          {duration ?? NO_VALUE}
        </span>
      </td>
      <td style={s.td}>
        {findings.length === 0 ? (
          <span style={s.muted}>{NO_VALUE}</span>
        ) : (
          <span style={s.findings}>
            {findings.map((f) => {
              const sev = SEV[f.severity];
              const SevIcon = Icon[sev.icon];
              return (
                <span key={f.key} style={{ ...s.finding, color: sev.c }}>
                  <SevIcon aria-hidden="true" size={12} />
                  <span className="tnum">{run.findings[f.key]}</span>
                  <span className="dd-sr-only">{t(`common.severity.${f.key}`)}</span>
                </span>
              );
            })}
          </span>
        )}
      </td>
      <td style={s.td}>
        <span className="mono tnum" style={cost ? s.cost : s.muted}>
          {cost ?? NO_VALUE}
        </span>
      </td>
      <td style={s.td}>
        <div style={s.statusCell}>
          <span style={s.nowrap}>
            <Badge color={tone.c} bg={tone.bg} dot>
              {t(`common.runStatus.${run.status}`)}
            </Badge>
          </span>
          {run.verdict && <span style={s.verdict}>{t(`common.verdict.${run.verdict}`)}</span>}
        </div>
      </td>
      <td style={s.td}>
        <span style={s.links}>
          <Link
            href={traceTo}
            scroll={false}
            style={s.link}
            aria-label={t("runs.table.traceLabel", { number: run.pr_number })}
          >
            <Icon.Activity aria-hidden="true" size={11} />
            {t("runs.table.trace")}
          </Link>
          {actionsUrl && (
            <a
              href={actionsUrl}
              target="_blank"
              rel="noopener noreferrer"
              style={s.link}
              aria-label={t("runs.table.actionsLabel", { number: run.pr_number })}
            >
              {t("runs.table.actions")}
              <Icon.ExternalLink aria-hidden="true" size={11} />
            </a>
          )}
        </span>
      </td>
    </tr>
  );
}
