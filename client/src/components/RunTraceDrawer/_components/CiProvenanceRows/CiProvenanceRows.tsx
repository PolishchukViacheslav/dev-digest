/* CiProvenanceRows — Configuration rows of a CI run's trace (CI-AC36): source, manifest version, the
   reviewed head commit, runner and dependency versions, and the GitHub Actions run. Every value comes
   from the stored trace; the Actions link is shown only when it is a github.com URL. */
"use client";

import { useTranslations } from "next-intl";
import { Badge, Icon } from "@devdigest/ui";
import type { RunTrace } from "@devdigest/shared";
import { safeActionsUrl } from "@/components/CiRunsTable/helpers";
import { NO_VALUE } from "@/lib/format";
import { s } from "@/components/RunTraceDrawer/styles";
import { Row } from "@/components/RunTraceDrawer/_components/atoms";

type CiProvenanceRowsProps = { config: RunTrace["config"] };

/** Length of the commit SHA shown in the row (the full SHA is in the title). */
const SHORT_SHA = 7;

export function CiProvenanceRows({ config }: CiProvenanceRowsProps) {
  const t = useTranslations("runs");
  const actionsUrl = config.actions_run_url ? safeActionsUrl(config.actions_run_url) : null;
  const dependencies = Object.entries(config.dependencies ?? {});

  return (
    <>
      <Row label={t("trace.config.source")}>
        <Badge color="var(--warn)" bg="var(--warn-bg)" icon="Workflow">
          {t("trace.config.sourceCi")}
        </Badge>
      </Row>
      <Row label={t("trace.config.manifestVersion")}>
        <span className="mono" style={s.configProvider}>
          {config.version ? t("trace.config.versionValue", { version: config.version }) : NO_VALUE}
        </span>
      </Row>
      <Row label={t("trace.config.commit")}>
        {config.commit_sha ? (
          <span className="mono" style={s.configProvider} title={config.commit_sha}>
            {config.commit_sha.slice(0, SHORT_SHA)}
          </span>
        ) : (
          <span style={s.specsNone}>{NO_VALUE}</span>
        )}
      </Row>
      <Row label={t("trace.config.runner")}>
        <span className="mono" style={s.configProvider}>
          {config.runner_version ?? NO_VALUE}
        </span>
      </Row>
      <Row label={t("trace.config.dependencies")}>
        {dependencies.length === 0 ? (
          <span style={s.specsNone}>{NO_VALUE}</span>
        ) : (
          <span className="mono" style={s.ciDependencies}>
            {dependencies
              .map(([name, version]) => t("trace.config.dependency", { name, version }))
              .join(" · ")}
          </span>
        )}
      </Row>
      <Row label={t("trace.config.actionsRun")}>
        {actionsUrl ? (
          <a href={actionsUrl} target="_blank" rel="noopener noreferrer" style={s.ciLink}>
            {t("trace.config.actionsRunLink")}
            <Icon.ExternalLink aria-hidden="true" size={11} />
          </a>
        ) : (
          <span style={s.specsNone}>{NO_VALUE}</span>
        )}
      </Row>
    </>
  );
}
