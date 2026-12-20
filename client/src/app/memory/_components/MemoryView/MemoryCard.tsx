"use client";

import { useTranslations } from "next-intl";
import type { MemoryEntry } from "@devdigest/shared";
import { Badge, ConfidenceNum, Icon } from "@devdigest/ui";
import { KIND_STYLE, SCOPE_COLOR } from "./constants";
import { sourcePrs, usedLabel } from "./helpers";
import { s } from "./styles";

type MemoryCardProps = {
  entry: MemoryEntry;
  active: boolean;
  /** Epoch ms used for the "used … ago" line, so a list renders against one clock. */
  now: number;
  onSelect: (id: string) => void;
};

/** One entry: kind pill, scope badge, confidence, content, source PR chips and the last-used date. */
export function MemoryCard({ entry, active, now, onSelect }: MemoryCardProps) {
  const t = useTranslations("memory");
  const kind = KIND_STYLE[entry.kind];
  const KindIcon = Icon[kind.icon];
  const used = usedLabel(entry.last_used_at, now);

  return (
    <li>
      <button
        type="button"
        aria-pressed={active}
        onClick={() => onSelect(entry.id)}
        style={{
          ...s.card,
          border: `1px solid ${active ? "var(--border-strong)" : "var(--border)"}`,
          background: active ? "var(--bg-hover)" : "var(--bg-elevated)",
          opacity: entry.state === "archived" ? 0.65 : 1,
        }}
      >
        <span style={s.cardTop}>
          <span style={s.kindPill(kind.color)}>
            <KindIcon size={11} />
            {t(`kind.${entry.kind}`)}
          </span>
          <Badge color={SCOPE_COLOR[entry.scope]} bg="transparent" style={s.scopeBadge(SCOPE_COLOR[entry.scope])}>
            {t(`scope.${entry.scope}`)}
          </Badge>
          {entry.state === "archived" && <Badge>{t("card.archived")}</Badge>}
          <span style={s.cardConfidence}>
            <ConfidenceNum value={entry.confidence} />
          </span>
        </span>
        <span style={s.cardContent}>{entry.content}</span>
        <span style={s.cardBottom}>
          {sourcePrs(entry).map((pr) => (
            <span key={pr} className="mono" style={s.prChip}>
              #{pr}
            </span>
          ))}
          <span style={s.used}>{t(`card.${used.key}`, { days: used.days })}</span>
        </span>
      </button>
    </li>
  );
}
