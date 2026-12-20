"use client";

import { useTranslations } from "next-intl";
import type { MemoryEntry } from "@devdigest/shared";
import { Badge, ConfidenceNum, Icon } from "@devdigest/ui";
import { KIND_STYLE, SCOPE_COLOR } from "./constants";
import { parseInline, sourcePrs, usedDate } from "./helpers";
import { s } from "./styles";

type MemoryCardProps = {
  entry: MemoryEntry;
  active: boolean;
  onSelect: (id: string) => void;
};

/** One entry: kind pill, scope badge, confidence, content, source PR chips and the last-used date ("used 2026-05-20"). */
export function MemoryCard({ entry, active, onSelect }: MemoryCardProps) {
  const t = useTranslations("memory");
  const kind = KIND_STYLE[entry.kind];
  const KindIcon = Icon[kind.icon];
  const used = usedDate(entry.last_used_at);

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
        <span style={s.cardContent}>
          {parseInline(entry.content).map((part, i) =>
            part.kind === "bold" ? (
              <strong key={i}>{part.text}</strong>
            ) : part.kind === "code" ? (
              <code key={i} className="mono" style={s.inlineCode}>
                {part.text}
              </code>
            ) : (
              part.text
            ),
          )}
        </span>
        <span style={s.cardBottom}>
          {sourcePrs(entry).map((pr) => (
            <span key={pr} className="mono" style={s.prChip}>
              #{pr}
            </span>
          ))}
          <span style={s.used}>{used ? t("card.used", { date: used }) : t("card.neverUsed")}</span>
        </span>
      </button>
    </li>
  );
}
