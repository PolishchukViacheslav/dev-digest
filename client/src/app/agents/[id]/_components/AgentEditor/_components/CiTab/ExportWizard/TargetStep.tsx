"use client";

import { useTranslations } from "next-intl";
import type { CiTarget } from "@devdigest/shared";
import { TextInput, Button, FormField } from "@devdigest/ui";
import { s } from "./styles";

interface TargetStepProps {
  repo: string;
  setRepo: (repo: string) => void;
  target: CiTarget;
  setTarget: (target: CiTarget) => void;
  onNext: () => void;
  onClose: () => void;
}

export function TargetStep({ repo, setRepo, target, setTarget, onNext, onClose }: TargetStepProps) {
  const t = useTranslations("ci.exportWizard");

  const targets: Array<{ id: CiTarget; label: string; desc: string }> = [
    { id: "gha", label: t("targets.gha"), desc: t("targets.ghaDesc") },
    { id: "circle", label: t("targets.circle"), desc: t("targets.circleDesc") },
    { id: "jenkins", label: t("targets.jenkins"), desc: t("targets.jenkinsDesc") },
    { id: "cli", label: t("targets.cli"), desc: t("targets.cliDesc") },
  ];

  return (
    <div style={s.step}>
      <div style={s.section}>
        <label style={s.label}>CI Platform</label>
        <div style={s.targetsGrid}>
          {targets.map((tgt) => (
            <button
              key={tgt.id}
              onClick={() => setTarget(tgt.id)}
              style={{
                ...s.targetCard,
                ...(target === tgt.id ? s.targetCardActive : {}),
              }}
            >
              <div style={s.targetLabel}>{tgt.label}</div>
              <div style={s.targetDesc}>{tgt.desc}</div>
              {tgt.id === "gha" && <div style={s.recommended}>{t("recommended")}</div>}
            </button>
          ))}
        </div>
      </div>

      <div style={s.section}>
        <FormField label={t("repoLabel")} hint={t("repoHint")}>
          <TextInput placeholder={t("repoPlaceholder")} value={repo} onChange={(v) => setRepo(v)} />
        </FormField>
      </div>

      <div style={s.actions}>
        <Button onClick={onClose}>{t("back")}</Button>
        <Button onClick={onNext} disabled={!repo || !target}>
          {t("continue")}
        </Button>
      </div>
    </div>
  );
}
