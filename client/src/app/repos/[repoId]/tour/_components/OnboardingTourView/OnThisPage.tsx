import { useTranslations } from "next-intl";
import { SECTION_KINDS, sectionAnchor } from "./helpers";
import { s } from "./styles";

/** Left-hand navigation: one in-page link per section. */
export function OnThisPage() {
  const t = useTranslations("onboarding");
  return (
    <nav aria-label={t("onThisPage")} style={s.toc}>
      <div style={s.tocTitle} aria-hidden="true">
        {t("onThisPage")}
      </div>
      <ul style={s.tocList}>
        {SECTION_KINDS.map((kind) => (
          <li key={kind}>
            <a href={`#${sectionAnchor(kind)}`} style={s.link}>
              {t(`section.${kind}`)}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
