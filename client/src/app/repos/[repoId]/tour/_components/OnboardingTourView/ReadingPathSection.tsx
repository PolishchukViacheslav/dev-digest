"use client";

import { useTranslations } from "next-intl";
import type { OnboardingSection } from "@devdigest/shared";
import { SectionCard } from "./SectionCard";
import { s } from "./styles";

export function ReadingPathSection({ section }: { section: OnboardingSection | undefined }) {
  const t = useTranslations("onboarding");
  const links = section?.links ?? [];
  return (
    <SectionCard kind="reading_path">
      {links.length === 0 ? (
        <p style={s.note}>{t("empty.reading_path")}</p>
      ) : (
        <ol style={s.rows}>
          {links.map((link, i) => (
            <li key={link.path} style={s.row}>
              <span style={s.index}>{i + 1}.</span>
              <span style={s.rowText}>
                <span style={s.path}>{link.path}</span>
                {link.note && <span style={s.why}>{link.note}</span>}
              </span>
            </li>
          ))}
        </ol>
      )}
    </SectionCard>
  );
}
