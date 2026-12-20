"use client";

import { useTranslations } from "next-intl";
import type { CiInstallation, CiRunStatus } from "@devdigest/shared";
import { Badge, Icon } from "@devdigest/ui";
import { CI_RUN_STATUS_TONE, GITHUB_URL_PREFIX } from "@/components/CiRunsTable/constants";
import { INSTALL_STATUS_TONE } from "./constants";
import { relativeAge } from "./helpers";
import { s } from "./styles";

const isRunStatus = (v: string): v is CiRunStatus => v in CI_RUN_STATUS_TONE;
const UNKNOWN_TONE = { c: "var(--text-secondary)", bg: "var(--bg-hover)" };

/** One repository running the agent: CI system, installation status, "Update available", the last
 *  CI run (or "runs not ingested" for non-GitHub targets), the CI file version and the setup PR (CI-AC22). */
export function InstallationRow({ installation, now }: { installation: CiInstallation; now: number }) {
  const t = useTranslations("ci");
  const tone = INSTALL_STATUS_TONE[installation.status];
  const prUrl = installation.setup_pr_url?.startsWith(GITHUB_URL_PREFIX) ? installation.setup_pr_url : null;

  return (
    <li style={s.row}>
      <div style={s.rowMain}>
        <Icon.GitBranch aria-hidden="true" size={16} style={s.rowIcon} />
        <span className="mono" style={s.repo}>
          {installation.repo}
        </span>
        <Badge icon="Workflow">{t(`common.targets.${installation.target_type}`)}</Badge>
        <Badge color={tone.c} bg={tone.bg} dot>
          {t(`ciTab.installStatus.${installation.status}`)}
        </Badge>
        {installation.update_available && (
          <span title={t("ciTab.updateAvailableTitle")}>
            <Badge color="var(--warn)" bg="var(--warn-bg)" icon="ArrowUp">
              {t("ciTab.updateAvailable")}
            </Badge>
          </span>
        )}
        <LastRun installation={installation} now={now} />
      </div>
      <div style={s.rowMeta}>
        <span className="mono" title={t("ciTab.ciFileVersionTitle")}>
          {t("ciTab.ciFileVersion", { version: installation.ci_file_version })}
        </span>
        {prUrl && installation.setup_pr_number != null && (
          <a href={prUrl} target="_blank" rel="noopener noreferrer" style={s.metaLink}>
            {t("ciTab.setupPr", { number: installation.setup_pr_number })}
          </a>
        )}
      </div>
    </li>
  );
}

function LastRun({ installation, now }: { installation: CiInstallation; now: number }) {
  const t = useTranslations("ci");
  if (!installation.runs_ingested) return <span style={s.lastRun}>{t("ciTab.runsNotIngested")}</span>;
  const run = installation.last_run;
  if (!run) return <span style={s.lastRun}>{t("ciTab.noRunsYet")}</span>;

  const { status } = run;
  const tone = isRunStatus(status) ? CI_RUN_STATUS_TONE[status] : UNKNOWN_TONE;
  return (
    <span style={s.lastRun}>
      <Badge color={tone.c} bg={tone.bg} dot>
        {isRunStatus(status) ? t(`common.runStatus.${status}`) : status}
      </Badge>
      <time dateTime={run.ran_at}>{t("ciTab.ago", relativeAge(run.ran_at, now))}</time>
    </span>
  );
}
