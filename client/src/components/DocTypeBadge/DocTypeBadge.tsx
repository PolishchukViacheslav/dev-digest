/* DocTypeBadge — a repository document's type (specs / docs / insights / other) as a tinted badge.
   Shared by the Project Context page and the Context tabs' document picker. */
"use client";

import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { ProjectDocType } from "@devdigest/shared";

const TYPE_TONE = {
  specs: { color: "var(--accent)", bg: "var(--accent-bg)" },
  docs: { color: "var(--ok)", bg: "var(--ok-bg)" },
  insights: { color: "var(--warn)", bg: "var(--warn-bg)" },
  other: { color: "var(--text-secondary)", bg: "var(--bg-hover)" },
} satisfies Record<ProjectDocType, { color: string; bg: string }>;

export function DocTypeBadge({ type }: { type: ProjectDocType }) {
  const t = useTranslations("projectContext");
  const tone = TYPE_TONE[type];
  return (
    <Badge color={tone.color} bg={tone.bg} mono>
      {t(`doc.type.${type}`)}
    </Badge>
  );
}
