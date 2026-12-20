/* AgentCard — model chip, skills count, enabled toggle. Stats are an A5 mount;
   we render the provider/model + skill count here. With `href`, the agent name is
   a link stretched over the card, so the whole card opens the agent; the toggle and
   the delete button sit above it. */
"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Icon, Badge, Toggle } from "@devdigest/ui";
import type { Agent } from "@devdigest/shared";
import { useDeleteAgent } from "../../../../lib/hooks/agents";
import { modelColor } from "./helpers";
import { s } from "./styles";

export function AgentCard({
  ag,
  active,
  skillCount,
  href,
  onToggle,
  onDeleted,
}: {
  ag: Agent;
  active?: boolean;
  skillCount?: number;
  /** Where the card leads (the agent editor). */
  href?: string;
  onToggle?: (enabled: boolean) => void;
  /** Called after the agent was deleted (e.g. leave its editor page). */
  onDeleted?: () => void;
}) {
  const t = useTranslations("agents");
  const del = useDeleteAgent();
  const color = modelColor(ag.model);
  return (
    <div style={s.card(!!active, ag.enabled)}>
      <div style={s.headerRow}>
        <div style={s.iconBox}>
          <Icon.Cpu size={15} />
        </div>
        {href ? (
          <Link
            href={href}
            className="dd-stretch"
            aria-current={active ? "page" : undefined}
            style={s.name}
          >
            {ag.name}
          </Link>
        ) : (
          <span style={s.name}>{ag.name}</span>
        )}
        {onToggle && (
          <span style={s.raised}>
            <Toggle
              on={ag.enabled}
              onChange={onToggle}
              size={14}
              aria-label={t("card.enabledLabel", { name: ag.name })}
            />
          </span>
        )}
        <button
          type="button"
          onClick={() => {
            if (window.confirm(`Delete agent "${ag.name}"? This cannot be undone.`)) {
              del.mutate(ag.id, { onSuccess: () => onDeleted?.() });
            }
          }}
          disabled={del.isPending}
          title="Delete agent"
          aria-label="Delete agent"
          style={s.deleteBtn(del.isPending)}
        >
          <Icon.Trash size={14} style={del.isPending ? { animation: "ddspin 1s linear infinite" } : undefined} />
        </button>
      </div>
      <div style={s.description}>{ag.description || t("card.noDescription")}</div>
      <div style={s.metaRow}>
        <span className="mono" style={s.modelChip(color)}>
          {ag.model}
        </span>
        {skillCount != null && (
          <Badge color="var(--text-secondary)" icon="Sparkles">
            {t("card.skillCount", { count: skillCount })}
          </Badge>
        )}
      </div>
      {/* TODO: T4 add stats line from useGetAgentPerformance(30): "<n> runs · <x>% accept · $<avg> avg" */}
    </div>
  );
}
