/* SkillCard — name, description, type and source badges, enabled toggle and delete.
   The name is a link stretched over the card, so the whole card opens the skill; the
   toggle and the delete button sit above it. */
"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Badge, Icon, Toggle } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { SkillTypeBadge } from "@/components/SkillTypeBadge/SkillTypeBadge";
import { useDeleteSkill } from "@/lib/hooks/useDeleteSkill";
import { useUpdateSkill } from "@/lib/hooks/useUpdateSkill";
import { SOURCE_ICON, UNTRUSTED_SOURCES } from "./constants";
import { s } from "./styles";

export function SkillCard({
  skill,
  href,
  active,
  onDeleted,
}: {
  skill: Skill;
  /** Where the card leads (the skill editor). */
  href: string;
  active?: boolean;
  /** Called after the skill was deleted (e.g. leave its editor page). */
  onDeleted?: () => void;
}) {
  const t = useTranslations("skills");
  const update = useUpdateSkill();
  const del = useDeleteSkill();
  // Once enabled, someone has vetted it.
  const needsVetting = UNTRUSTED_SOURCES.has(skill.source) && !skill.enabled;

  const remove = () => {
    if (window.confirm(t("card.deleteConfirm", { name: skill.name }))) {
      del.mutate({ skillId: skill.id }, { onSuccess: () => onDeleted?.() });
    }
  };

  return (
    <div style={s.card(!!active, skill.enabled)}>
      <div style={s.headerRow}>
        <div style={s.iconBox}>
          <Icon.Sparkles aria-hidden="true" size={15} />
        </div>
        <Link href={href} className="dd-stretch" aria-current={active ? "page" : undefined} style={s.name}>
          {skill.name}
        </Link>
        <span style={s.raised}>
          <Toggle
            on={skill.enabled}
            onChange={(enabled) => update.mutate({ skillId: skill.id, patch: { enabled } })}
            size={14}
            aria-label={t("card.enabledLabel", { name: skill.name })}
          />
        </span>
        <button
          type="button"
          onClick={remove}
          disabled={del.isPending}
          title={t("card.delete", { name: skill.name })}
          aria-label={t("card.delete", { name: skill.name })}
          style={s.deleteBtn(del.isPending)}
        >
          <Icon.Trash aria-hidden="true" size={14} style={del.isPending ? s.spin : undefined} />
        </button>
      </div>
      <div style={s.description}>{skill.description || t("card.noDescription")}</div>
      <div style={s.metaRow}>
        <SkillTypeBadge type={skill.type} />
        <Badge color="var(--text-muted)" icon={SOURCE_ICON[skill.source]}>
          {t(`listItem.source.${skill.source}`)}
        </Badge>
        {needsVetting && (
          <span title={t("listItem.vettingTitle")}>
            <Badge color="var(--warn)" bg="var(--warn-bg)" icon="AlertTriangle">
              {t("listItem.needsVetting")}
            </Badge>
          </span>
        )}
      </div>
    </div>
  );
}
