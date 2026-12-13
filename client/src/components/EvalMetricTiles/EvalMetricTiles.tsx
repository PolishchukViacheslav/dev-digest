/* EvalMetricTiles — recall, precision, citation and pass tiles of an agent's latest finished run,
   each ratio with its delta to the previous finished run. `tab` = 4 tiles; `page` = 3 tiles + sparklines. */
"use client";

import { useTranslations } from "next-intl";
import { Sparkline } from "@devdigest/ui";
import type { EvalRunSummary } from "@devdigest/shared";
import { deltaLabel, deltaPts, formatPct, passLabel } from "@/lib/evalFormat";
import { NO_VALUE } from "@/lib/format";
import { s } from "./styles";

type Trends = { recall: number[]; precision: number[]; citation: number[] };

type EvalMetricTilesProps = {
  latest: EvalRunSummary | null;
  previous: EvalRunSummary | null;
  variant: "tab" | "page";
  trends?: Trends;
};

type RatioKey = "recall" | "precision" | "citation_pass_rate";

const RATIOS = [
  { id: "recall", metric: "recall", trend: "recall" },
  { id: "precision", metric: "precision", trend: "precision" },
  { id: "citation", metric: "citation_pass_rate", trend: "citation" },
] as const satisfies readonly { id: string; metric: RatioKey; trend: keyof Trends }[];

export function EvalMetricTiles({ latest, previous, variant, trends }: EvalMetricTilesProps) {
  const t = useTranslations("eval.common");
  const metrics = latest?.metrics ?? null;
  const prevMetrics = previous?.metrics ?? null;

  return (
    <dl style={s.row}>
      {RATIOS.map(({ id, metric, trend }) => {
        const value = metrics?.[metric] ?? null;
        const pts = deltaPts(value, prevMetrics?.[metric]);
        const series = trends?.[trend];
        return (
          <div key={id} style={s.tile}>
            <dt style={s.label}>{t(`metrics.${id}`)}</dt>
            <dd style={{ ...s.value, marginInlineStart: 0 }}>{formatPct(value)}</dd>
            {pts !== null && (
              <dd style={{ ...(pts > 0 ? s.deltaUp : pts < 0 ? s.deltaDown : s.deltaFlat), marginInlineStart: 0 }}>
                {deltaLabel(pts)}
              </dd>
            )}
            {id === "citation" && metrics && (
              <dd style={{ ...s.meta, marginInlineStart: 0 }}>
                {t("invalidCount", { count: metrics.invalid_citations })}
              </dd>
            )}
            {variant === "page" && series && series.length > 1 && (
              <dd style={{ margin: 0 }}>
                <Sparkline data={series} />
              </dd>
            )}
          </div>
        );
      })}
      {variant === "tab" && (
        <div style={s.tile}>
          <dt style={s.label}>{t("metrics.pass")}</dt>
          <dd style={{ ...s.value, marginInlineStart: 0 }}>{metrics ? passLabel(metrics) : NO_VALUE}</dd>
          {metrics && metrics.errored > 0 && (
            <dd style={{ ...s.meta, marginInlineStart: 0 }}>{t("erroredCount", { count: metrics.errored })}</dd>
          )}
        </div>
      )}
    </dl>
  );
}
