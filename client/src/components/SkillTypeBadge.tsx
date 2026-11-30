/* SkillTypeBadge — a skill's type (rubric / convention / security / custom) as a tinted
   badge. Shared by the Skills screens and the Agent Editor's Skills tab. */
"use client";

import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { SkillType } from "@devdigest/shared";

const TYPE_TONE = {
  rubric: { color: "var(--accent)", bg: "var(--accent-bg)" },
  convention: { color: "var(--ok)", bg: "var(--ok-bg)" },
  security: { color: "var(--crit)", bg: "var(--crit-bg)" },
  custom: { color: "var(--text-secondary)", bg: "var(--bg-hover)" },
} satisfies Record<SkillType, { color: string; bg: string }>;

export function SkillTypeBadge({ type }: { type: SkillType }) {
  const t = useTranslations("skills");
  const tone = TYPE_TONE[type];
  return (
    <Badge color={tone.color} bg={tone.bg} mono>
      {t(`listItem.type.${type}`)}
    </Badge>
  );
}
