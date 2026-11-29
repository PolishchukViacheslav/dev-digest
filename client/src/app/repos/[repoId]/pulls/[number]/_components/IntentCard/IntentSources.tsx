"use client";

import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { IntentSource } from "@devdigest/shared";
import { SOURCE_STATUS_TONE } from "./constants";
import { TONE_COLOR, s } from "./styles";

export function IntentSources({ sources }: { sources: IntentSource[] }) {
  const t = useTranslations("intent");
  if (sources.length === 0) return null;
  return (
    <div>
      <h4 style={s.heading}>{t("sources.title")}</h4>
      <ul style={s.list}>
        {sources.map((src) => {
          const tone = TONE_COLOR[SOURCE_STATUS_TONE[src.status]];
          return (
            <li key={`${src.kind}:${src.ref}`} style={s.sourceItem}>
              <span>{t(`sources.kind.${src.kind}`)}</span>
              <span className="mono" style={s.sourceRef}>
                {src.ref}
              </span>
              <Badge color={tone.color} bg={tone.bg}>
                {t(`sources.status.${src.status}`)}
              </Badge>
              {src.detail && <span style={s.sourceDetail}>{src.detail}</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
