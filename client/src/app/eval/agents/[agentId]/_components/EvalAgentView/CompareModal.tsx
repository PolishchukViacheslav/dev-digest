"use client";

import { useTranslations } from "next-intl";
import { Button, Modal } from "@devdigest/ui";
import { deltaLabel, deltaPts, formatPct } from "@/lib/evalFormat";
import { formatCost, NO_VALUE } from "@/lib/format";
import { useCompareEvalRuns } from "@/lib/hooks/useCompareEvalRuns";
import { formatDuration } from "./helpers";
import { s } from "./styles";

type CompareModalProps = { agentId: string; base: string; head: string; onClose: () => void };

/** Base (older) → head (newer): metric deltas, config changes and the system prompt diff. */
export function CompareModal({ agentId, base, head, onClose }: CompareModalProps) {
  const t = useTranslations("eval.compare");
  const tc = useTranslations("eval.common");
  const { data, isLoading, isError, refetch } = useCompareEvalRuns(agentId, base, head);

  const body = (() => {
    if (isLoading) return <p style={s.muted}>{t("loading")}</p>;
    if (isError || !data) {
      return (
        <div role="alert" style={s.error}>
          {tc("loadError")} <Button size="sm" onClick={() => refetch()}>{tc("retry")}</Button>
        </div>
      );
    }
    const b = data.base.metrics;
    const h = data.head.metrics;
    const ratios = [
      { id: "recall", b: b?.recall, h: h?.recall },
      { id: "precision", b: b?.precision, h: h?.precision },
      { id: "citation", b: b?.citation_pass_rate, h: h?.citation_pass_rate },
    ] as const;
    const cfg = data.config_diff;
    const changes = [
      cfg.provider && `${cfg.provider[0]} → ${cfg.provider[1]}`,
      cfg.model && `${cfg.model[0]} → ${cfg.model[1]}`,
      cfg.strategy && `${cfg.strategy[0]} → ${cfg.strategy[1]}`,
      ...cfg.skills.added.map((n) => `+ ${n}`),
      ...cfg.skills.removed.map((n) => `− ${n}`),
      ...cfg.skills.version_changed.map((v) => `${v.name} v${v.base} → v${v.head}`),
    ].filter((x): x is string => Boolean(x));
    const promptChanged = data.config_diff.system_prompt.some((l) => l.op !== "equal");
    const costDelta = data.delta.cost_usd;

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <p style={s.subtitle}>{data.same_dataset ? t("sameDataset") : t("differentDataset")}</p>
        <table style={s.table}>
          <thead>
            <tr>
              <th style={s.th}>{t("metric")}</th>
              <th style={s.th}>{t("base")}</th>
              <th style={s.th}>{t("head")}</th>
              <th style={s.th}>{t("delta")}</th>
            </tr>
          </thead>
          <tbody>
            {ratios.map((r) => {
              const pts = deltaPts(r.h, r.b);
              return (
                <tr key={r.id}>
                  <td style={s.td}>{t(r.id)}</td>
                  <td style={s.td}>{formatPct(r.b)}</td>
                  <td style={s.td}>{formatPct(r.h)}</td>
                  <td style={s.td}>{pts === null ? NO_VALUE : deltaLabel(pts)}</td>
                </tr>
              );
            })}
            <tr>
              <td style={s.td}>{t("cost")}</td>
              <td style={s.td}>{formatCost(data.base.cost_usd)}</td>
              <td style={s.td}>{formatCost(data.head.cost_usd)}</td>
              <td style={s.td}>{costDelta == null ? NO_VALUE : `${costDelta > 0 ? "+" : costDelta < 0 ? "−" : ""}${formatCost(Math.abs(costDelta))}`}</td>
            </tr>
            <tr>
              <td style={s.td}>{t("duration")}</td>
              <td style={s.td}>{formatDuration(data.base.duration_ms) ?? NO_VALUE}</td>
              <td style={s.td}>{formatDuration(data.head.duration_ms) ?? NO_VALUE}</td>
              <td style={s.td} />
            </tr>
          </tbody>
        </table>
        {changes.length > 0 && (
          <ul style={{ margin: 0, paddingInlineStart: 18, fontSize: 13 }}>
            {changes.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        )}
        <h3 style={s.h2}>{t("promptDiff")}</h3>
        {promptChanged ? (
          <ul style={s.diffBox}>
            {cfg.system_prompt.map((l, i) => (
              <li key={i} style={l.op === "add" ? s.diffAdd : l.op === "remove" ? s.diffRemove : s.diffEqual}>
                {l.op === "equal" ? (
                  <span aria-hidden="true">{"  "}</span>
                ) : (
                  <>
                    <span aria-hidden="true">{l.op === "add" ? "+ " : "− "}</span>
                    <span style={s.srOnly}>{l.op === "add" ? t("added") : t("removed")}: </span>
                  </>
                )}
                {l.text}
              </li>
            ))}
          </ul>
        ) : (
          <p style={s.muted}>{t("noPromptChange")}</p>
        )}
      </div>
    );
  })();

  const title = data
    ? t("title", { base: data.base.agent_version, head: data.head.agent_version })
    : t("loading");
  return (
    <Modal title={title} onClose={onClose} footer={<Button onClick={onClose}>{t("close")}</Button>}>
      <div style={{ padding: 24, overflow: "auto" }}>{body}</div>
    </Modal>
  );
}
