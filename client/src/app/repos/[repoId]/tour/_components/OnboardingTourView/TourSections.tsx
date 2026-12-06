import { useTranslations } from "next-intl";
import type { OnboardingTour } from "@devdigest/shared";
import { SECTION_KINDS } from "./helpers";
import { s } from "./styles";

/** Placeholder slot: section names only. The section components replace this body. */
export function TourSections({ tour }: { tour: OnboardingTour }) {
  const t = useTranslations("onboarding");
  void tour;
  return (
    <ol style={s.sections} aria-label={t("sections")}>
      {SECTION_KINDS.map((kind) => (
        <li key={kind} style={s.sectionPlaceholder}>
          {t(`section.${kind}`)}
        </li>
      ))}
    </ol>
  );
}
