"use client";

import { useTranslations } from "next-intl";
import type { CiTrigger, CiPostAs } from "@devdigest/shared";
import { Button } from "@devdigest/ui";
import { s } from "./styles";

interface ConfigureStepProps {
  triggers: CiTrigger[];
  setTriggers: (triggers: CiTrigger[]) => void;
  postAs: CiPostAs;
  setPostAs: (postAs: CiPostAs) => void;
  onBack: () => void;
  onNext: () => void;
}

export function ConfigureStep({
  triggers,
  setTriggers,
  postAs,
  setPostAs,
  onBack,
  onNext,
}: ConfigureStepProps) {
  const t = useTranslations("ci.exportWizard");

  const triggerOptions = ["opened", "synchronize", "reopened"] as const;

  return (
    <div style={s.step}>
      <div style={s.section}>
        <label style={s.label}>{t("triggerLabel")}</label>
        {triggerOptions.map((opt) => (
          <label key={opt} style={checkboxLabel}>
            <input
              type="checkbox"
              checked={triggers.includes(opt as CiTrigger)}
              onChange={(e) => {
                if (e.target.checked) {
                  setTriggers([...triggers, opt as CiTrigger]);
                } else {
                  setTriggers(triggers.filter((tr) => tr !== opt));
                }
              }}
            />
            {opt}
          </label>
        ))}
      </div>

      <div style={s.section}>
        <label style={s.label}>{t("postResultsLabel")}</label>
        {["github_review", "pr_comment", "none"].map((opt) => (
          <label key={opt} style={checkboxLabel}>
            <input
              type="radio"
              name="postAs"
              checked={postAs === opt}
              onChange={() => setPostAs(opt as CiPostAs)}
            />
            {t(`postAs.${opt as "github_review" | "pr_comment" | "none"}`)}
          </label>
        ))}
      </div>

      <div style={s.actions}>
        <Button onClick={onBack}>{t("back")}</Button>
        <Button onClick={onNext}>{t("continue")}</Button>
      </div>
    </div>
  );
}

const checkboxLabel = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  fontSize: 13,
  cursor: "pointer",
} as const;
