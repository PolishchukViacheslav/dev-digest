"use client";

import { useTranslations } from "next-intl";
import type { CiTarget } from "@devdigest/shared";
import { Icon } from "@devdigest/ui";
import { GITHUB_URL_PREFIX, SECRET_KEY } from "./constants";
import { s } from "./styles";

type InstallResultProps = {
  repo: string;
  target: CiTarget;
} & ({ method: "open_pr"; prUrl: string | null } | { method: "zip" });

/** After Install: the PR link (or the zip note) and the reminder to add OPENROUTER_API_KEY to the
 *  CI system's secrets. The wizard stays open on this panel until "Done" (CI-AC5, CI-AC6). */
export function InstallResult(props: InstallResultProps) {
  const t = useTranslations("ci.exportWizard.result");
  const prUrl = props.method === "open_pr" && props.prUrl?.startsWith(GITHUB_URL_PREFIX) ? props.prUrl : null;

  return (
    <div aria-live="polite" style={s.result}>
      <div style={s.resultHead}>
        <Icon.CheckCircle aria-hidden="true" size={20} style={s.resultIcon} />
        <h3 style={s.resultTitle}>{props.method === "open_pr" ? t("prTitle") : t("zipTitle")}</h3>
      </div>
      <p style={s.resultBody}>
        {props.method === "open_pr" ? t("prBody", { repo: props.repo }) : t("zipBody", { repo: props.repo })}
      </p>
      {prUrl && (
        <div>
          <a href={prUrl} target="_blank" rel="noopener noreferrer" style={s.prLink}>
            {t("openPr")}
            <Icon.ExternalLink aria-hidden="true" size={13} />
          </a>
          <p className="mono" style={s.prUrl}>
            {prUrl}
          </p>
        </div>
      )}
      <div style={s.callout}>
        <Icon.Lock aria-hidden="true" size={15} style={s.calloutIcon} />
        <p style={s.calloutText}>{t("secret", { key: SECRET_KEY, target: props.target })}</p>
      </div>
    </div>
  );
}
