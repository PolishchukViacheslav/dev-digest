"use client";

import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import { s } from "./styles";

/** Says that a settings change regenerated the CI file and dropped the manual edits (decision Q16). */
export function EditsReplacedNotice({ spaced = false }: { spaced?: boolean }) {
  const t = useTranslations("ci.exportWizard");
  return (
    <div aria-live="polite" style={spaced ? { ...s.replaced, ...s.replacedSpaced } : s.replaced}>
      <Icon.AlertTriangle aria-hidden="true" size={14} style={s.replacedIcon} />
      <span>{t("editsReplaced")}</span>
    </div>
  );
}
