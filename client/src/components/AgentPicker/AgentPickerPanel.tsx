/* AgentPickerPanel — the open panel of the AgentPicker. It is mounted only while the picker is open,
   so the agent list and the estimates are fetched on open, not for every picker on a page. */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button, Checkbox, Icon } from "@devdigest/ui";
import { useAgents } from "@/lib/hooks/agents";
import { useGetAgentEstimates } from "@/lib/hooks/useGetAgentEstimates";
import { CONFIGURE_AGENTS_HREF } from "./constants";
import {
  checkedIds,
  enabledAgents,
  estimateSeconds,
  runButtonLabel,
  toggleId,
  type PanelPosition,
} from "./helpers";
import { s } from "./styles";

export function AgentPickerPanel({
  id,
  panelRef,
  position,
  pending,
  warnMerged,
  onConfirm,
  onClose,
}: {
  id: string;
  panelRef: React.Ref<HTMLDivElement>;
  position: PanelPosition;
  pending: boolean;
  warnMerged: boolean;
  onConfirm: (agentIds: string[]) => void;
  onClose: () => void;
}) {
  const t = useTranslations("prReview");
  const { data: allAgents, isLoading, isError } = useAgents();
  const { data: estimates } = useGetAgentEstimates();
  const agents = enabledAgents(allAgents);
  // The agents the user switched off: everything is checked until then.
  const [unchecked, setUnchecked] = React.useState<ReadonlySet<string>>(new Set());
  const ids = checkedIds(agents, unchecked);
  const label = runButtonLabel(agents, unchecked);
  const allChecked = agents.length > 0 && ids.length === agents.length;

  return (
    <div
      ref={panelRef}
      id={id}
      role="dialog"
      aria-label={t("runReview.pickTitle")}
      tabIndex={-1}
      style={s.panel(position)}
    >
      <div style={s.header}>
        <span style={s.title}>{t("runReview.pickTitle")}</span>
        {agents.length > 0 && (
          <button
            type="button"
            style={s.linkBtn}
            onClick={() => setUnchecked(allChecked ? new Set(agents.map((a) => a.id)) : new Set())}
          >
            {allChecked ? t("runReview.clear") : t("runReview.selectAll")}
          </button>
        )}
      </div>

      {warnMerged && (
        <div style={s.warn}>
          <Icon.AlertTriangle aria-hidden="true" size={13} style={{ color: "var(--warn)", flexShrink: 0 }} />
          <span>{t("runReview.mergedWarning")}</span>
        </div>
      )}

      {isLoading ? (
        <div style={s.note}>{t("runReview.loadingAgents")}</div>
      ) : isError ? (
        <div role="alert" style={s.note}>
          {t("runReview.agentsError")}
        </div>
      ) : agents.length === 0 ? (
        <div style={s.note}>{t("runReview.noEnabledAgents")}</div>
      ) : (
        <div style={s.list}>
          {agents.map((a) => {
            const seconds = estimateSeconds(estimates?.find((e) => e.agent_id === a.id));
            return (
              <div key={a.id} style={s.row}>
                <Checkbox
                  checked={!unchecked.has(a.id)}
                  onChange={() => setUnchecked((cur) => toggleId(cur, a.id))}
                  label={
                    <span style={s.rowLabel}>
                      <Icon.Cpu aria-hidden="true" size={14} style={s.rowIcon} />
                      <span style={s.agentName}>{a.name}</span>
                      <span className="tnum" style={s.estimate}>
                        {seconds == null ? t("runReview.noHistory") : t("runReview.estimate", { seconds })}
                      </span>
                    </span>
                  }
                />
              </div>
            );
          })}
        </div>
      )}

      <div style={s.footer}>
        <Button
          kind="primary"
          size="sm"
          full
          icon={label.key === "runMulti" ? "Users" : "Play"}
          loading={pending}
          disabled={ids.length === 0}
          onClick={() => onConfirm(ids)}
        >
          {label.key === "selectAgent" && t("runReview.selectAgent")}
          {label.key === "runOne" && t("runReview.runOne", { name: label.name })}
          {label.key === "runMulti" && t("runReview.runMulti", { count: label.count })}
        </Button>
        <Link href={CONFIGURE_AGENTS_HREF} style={s.configure} onClick={onClose}>
          <Icon.Settings aria-hidden="true" size={13} />
          {t("runReview.configureAgents")}
        </Link>
      </div>
    </div>
  );
}
