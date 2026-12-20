"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Icon } from "@devdigest/ui";
import { CI_SETUP_DOCS_URL } from "./constants";
import { repoTakenDetails } from "./helpers";
import type { InstallMethod } from "./wizardState";
import { s } from "./styles";

type InstallStepProps = {
  repo: string;
  fileCount: number;
  method: InstallMethod;
  /** The last Install failure of the chosen method, shown with its reason (CI-AC7). */
  error: Error | null;
  onMethod: (method: InstallMethod) => void;
};

/** Step 4: open a PR with the files (recommended) or download them as a zip (CI-AC5, CI-AC6). */
export function InstallStep({ repo, fileCount, method, error, onMethod }: InstallStepProps) {
  const t = useTranslations("ci");
  const id = React.useId();
  const name = `${id}-method`;
  const openPr = method === "open_pr";

  return (
    <div style={s.install}>
      <fieldset style={s.fieldset}>
        <legend className="dd-sr-only">{t("exportWizard.installStep.legend")}</legend>
        <label className="dd-field" style={openPr ? { ...s.option, ...s.optionOn } : s.option}>
          <input
            type="radio"
            className="dd-sr-only"
            name={name}
            value="open_pr"
            checked={openPr}
            onChange={() => onMethod("open_pr")}
          />
          <span style={s.optionHead}>
            <Icon.GitPullRequest
              aria-hidden="true"
              size={18}
              style={openPr ? s.optionIconOn : s.optionIcon}
            />
            <span style={{ ...s.optionTitle, ...s.optionTitleStrong }}>
              {t("exportWizard.installStep.openPrTitle")}
            </span>
            <Badge color="var(--accent-text)" bg="var(--bg-elevated)" style={s.pushRight}>
              {t("exportWizard.target.recommended")}
            </Badge>
          </span>
          <span style={s.optionBody}>
            {t.rich("exportWizard.installStep.openPrBody", {
              repo,
              count: fileCount,
              mono: (chunks) => <span className="mono">{chunks}</span>,
            })}
          </span>
        </label>
        <label className="dd-field" style={openPr ? s.option : { ...s.option, ...s.optionOn }}>
          <input
            type="radio"
            className="dd-sr-only"
            name={name}
            value="zip"
            checked={!openPr}
            onChange={() => onMethod("zip")}
          />
          <span style={s.optionHead}>
            <Icon.Copy aria-hidden="true" size={16} style={openPr ? s.optionIcon : s.optionIconOn} />
            <span style={s.optionTitle}>{t("exportWizard.installStep.zipTitle")}</span>
            <span style={s.optionHint}>{t("exportWizard.installStep.zipHint")}</span>
          </span>
        </label>
      </fieldset>

      {error && <InstallError error={error} repo={repo} />}

      <p style={s.help}>
        {t.rich("exportWizard.installStep.help", {
          link: (chunks) => (
            <a href={CI_SETUP_DOCS_URL} target="_blank" rel="noopener noreferrer" style={s.link}>
              {chunks}
            </a>
          ),
        })}
      </p>
    </div>
  );
}

function InstallError({ error, repo }: { error: Error; repo: string }) {
  const t = useTranslations("ci");
  const taken = repoTakenDetails(error);
  return (
    <div role="alert" style={s.error}>
      {taken
        ? t("exportWizard.installStep.repoTaken", {
            repo,
            agent: taken.agent,
            target: t(`common.targets.${taken.target}`),
          })
        : t("exportWizard.installStep.failed", { message: error.message })}
    </div>
  );
}
