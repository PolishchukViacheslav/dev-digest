"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import type { CiTarget } from "@devdigest/shared";
import { Badge, FormField, Icon, SelectInput } from "@devdigest/ui";
import { CI_TARGETS } from "./constants";
import { s } from "./styles";

type TargetStepProps = {
  target: CiTarget;
  repo: string;
  /** Imported repositories (`owner/name`) the agent can be exported to. */
  repos: readonly string[];
  onTarget: (target: CiTarget) => void;
  onRepo: (repo: string) => void;
};

/** Step 1: the CI system (2×2 cards, GitHub Actions recommended) and the target repository, picked
 *  from the imported ones (CI-AC1, CI-AC2). */
export function TargetStep({ target, repo, repos, onTarget, onRepo }: TargetStepProps) {
  const t = useTranslations("ci");
  const id = React.useId();
  const options = repo && !repos.includes(repo) ? [repo, ...repos] : [...repos];

  return (
    <div>
      <fieldset style={s.fieldset}>
        <legend className="dd-sr-only">{t("exportWizard.target.legend")}</legend>
        <div style={s.targetGrid}>
          {CI_TARGETS.map((card) => {
            const on = target === card.id;
            const CardIcon = Icon[card.icon];
            return (
              <label
                key={card.id}
                className="dd-field"
                style={on ? { ...s.targetCard, ...s.targetCardOn } : s.targetCard}
              >
                <input
                  type="radio"
                  className="dd-sr-only"
                  name={`${id}-target`}
                  value={card.id}
                  checked={on}
                  onChange={() => onTarget(card.id)}
                />
                <span style={s.targetHead}>
                  <span style={on ? { ...s.targetIcon, ...s.targetIconOn } : s.targetIcon}>
                    <CardIcon aria-hidden="true" size={18} />
                  </span>
                  <span style={s.targetName}>{t(`common.targets.${card.id}`)}</span>
                  {card.recommended && (
                    <Badge color="var(--accent-text)" bg="var(--accent-bg)" style={s.pushRight}>
                      {t("exportWizard.target.recommended")}
                    </Badge>
                  )}
                </span>
                <span style={s.targetDesc}>{t(`exportWizard.target.desc.${card.id}`)}</span>
              </label>
            );
          })}
        </div>
      </fieldset>

      {options.length > 0 ? (
        <FormField label={t("exportWizard.target.repoLabel")} hint={t("exportWizard.target.repoHint")}>
          <SelectInput value={repo} onChange={onRepo} options={options} />
        </FormField>
      ) : (
        <div style={s.noRepos}>
          <p>{t("exportWizard.target.noRepos")}</p>
          <Link href="/onboarding" style={s.link}>
            {t("exportWizard.target.importRepo")}
          </Link>
        </div>
      )}
    </div>
  );
}
