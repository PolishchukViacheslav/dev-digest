"use client";

import { useTranslations } from "next-intl";
import type { OnboardingSection } from "@devdigest/shared";
import { SectionCard } from "./SectionCard";
import { commandToCopy } from "./helpers";
import { useCopyCommand } from "./useCopyCommand";
import { s } from "./styles";

/** Numbered commands shown exactly as copied (with `cd <dir> &&` outside the root); the note is never copied. */
export function RunLocallySection({ section }: { section: OnboardingSection | undefined }) {
  const t = useTranslations("onboarding");
  const { copiedKey, copy } = useCopyCommand();
  const steps = section?.steps ?? [];
  return (
    <SectionCard kind="run_locally">
      {steps.length === 0 ? (
        <p style={s.note}>{t("empty.run_locally")}</p>
      ) : (
        <ol style={s.rows}>
          {steps.map((step, i) => {
            const key = `${step.cwd}\u0000${step.command}`;
            return (
              <li key={key} style={s.row}>
                <span style={s.index}>{i + 1}.</span>
                <span style={s.rowText}>
                  <code style={s.command}>{commandToCopy(step)}</code>
                  {step.note && <span style={s.why}>{step.note}</span>}
                </span>
                <button
                  type="button"
                  style={s.copyBtn}
                  aria-label={t("copyCommand", { command: commandToCopy(step) })}
                  onClick={() => copy(key, commandToCopy(step))}
                >
                  {t("copy")}
                </button>
                <span role="status" style={s.copied}>
                  {copiedKey === key ? t("copied") : ""}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </SectionCard>
  );
}
