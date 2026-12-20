"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { CiPostAs, CiTarget, CiTrigger } from "@devdigest/shared";
import { Badge, Chip, Icon } from "@devdigest/ui";
import { CI_TRIGGERS, POST_AS_OPTIONS } from "./constants";
import { EditsReplacedNotice } from "./EditsReplacedNotice";
import { s } from "./styles";

type ConfigureStepProps = {
  target: CiTarget;
  triggers: CiTrigger[];
  postAs: CiPostAs;
  editsReplaced: boolean;
  onToggleTrigger: (trigger: CiTrigger) => void;
  onPostAs: (postAs: CiPostAs) => void;
};

/** Step 3: trigger chips (GitHub Actions; a note for other systems), "Post results as" and the
 *  required-check callout. The CI file is regenerated from these choices (CI-AC4, CI-AC37). */
export function ConfigureStep({
  target,
  triggers,
  postAs,
  editsReplaced,
  onToggleTrigger,
  onPostAs,
}: ConfigureStepProps) {
  const t = useTranslations("ci");
  const id = React.useId();

  return (
    <div style={s.configure}>
      <fieldset style={s.fieldset}>
        <legend style={s.legend}>{t("exportWizard.configure.trigger")}</legend>
        {target === "gha" ? (
          <>
            <div style={s.chips}>
              {CI_TRIGGERS.map((trigger) => {
                const on = triggers.includes(trigger);
                return (
                  <Chip
                    key={trigger}
                    active={on}
                    icon={on ? "Check" : undefined}
                    onClick={() => onToggleTrigger(trigger)}
                  >
                    {`pull_request:${trigger}`}
                  </Chip>
                );
              })}
            </div>
            <p style={s.hint}>{t("exportWizard.configure.triggerHint")}</p>
          </>
        ) : (
          <p style={s.hint}>
            {t("exportWizard.configure.triggerNote", { system: t(`common.targets.${target}`) })}
          </p>
        )}
      </fieldset>

      <fieldset style={s.fieldset}>
        <legend style={s.legend}>{t("exportWizard.configure.postAs")}</legend>
        <div style={s.radios}>
          {POST_AS_OPTIONS.map((option) => (
            <label key={option} style={s.radio}>
              <input
                type="radio"
                name={`${id}-post-as`}
                value={option}
                checked={postAs === option}
                onChange={() => onPostAs(option)}
                style={s.radioInput}
              />
              {t(`exportWizard.configure.postAsOptions.${option}`)}
              {option === "github_review" && (
                <Badge color="var(--accent-text)" bg="var(--accent-bg)">
                  {t("exportWizard.target.recommended")}
                </Badge>
              )}
            </label>
          ))}
        </div>
      </fieldset>

      {editsReplaced && <EditsReplacedNotice />}

      <div style={s.callout}>
        <Icon.Info aria-hidden="true" size={15} style={s.calloutIcon} />
        <p style={s.calloutText}>
          {t.rich("exportWizard.configure.callout", { b: (chunks) => <b style={s.strong}>{chunks}</b> })}
        </p>
      </div>
    </div>
  );
}
