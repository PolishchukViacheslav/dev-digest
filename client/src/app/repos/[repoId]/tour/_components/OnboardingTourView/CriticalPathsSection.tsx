"use client";

import { useTranslations } from "next-intl";
import type { OnboardingSection } from "@devdigest/shared";
import { FileOpenLink } from "./FileOpenLink";
import { SectionCard } from "./SectionCard";
import { s } from "./styles";

interface CriticalPathsSectionProps {
  section: OnboardingSection | undefined;
  fullName: string | null;
  sha: string | null;
}

export function CriticalPathsSection({ section, fullName, sha }: CriticalPathsSectionProps) {
  const t = useTranslations("onboarding");
  const links = section?.links ?? [];
  return (
    <SectionCard kind="critical_paths">
      {links.length === 0 ? (
        <p style={s.note}>{t("empty.critical_paths")}</p>
      ) : (
        <ul style={s.rows}>
          {links.map((link) => (
            <li key={link.path} style={s.row}>
              <span style={s.rowText}>
                <span style={s.path}>{link.path}</span>
                {link.note && <span style={s.why}>{link.note}</span>}
              </span>
              <FileOpenLink fullName={fullName} sha={sha} path={link.path} label={t("open")} />
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}
