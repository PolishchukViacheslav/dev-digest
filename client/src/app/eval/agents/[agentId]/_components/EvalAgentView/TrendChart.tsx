"use client";

import { useTranslations } from "next-intl";
import { LineChart } from "@devdigest/ui";
import type { EvalRunSummary } from "@devdigest/shared";
import { s } from "./styles";

const COLORS = { recall: "var(--accent)", precision: "var(--ok, #3fb950)", citation: "var(--warn, #d29922)" };

/** Recall, precision and citation over the given runs (oldest → newest). The run table is its text equivalent. */
export function TrendChart({ runs }: { runs: EvalRunSummary[] }) {
  const t = useTranslations("eval.agentPage");
  if (runs.length < 2) return null;
  const pick = (k: "recall" | "precision" | "citation_pass_rate") => runs.map((r) => r.metrics?.[k] ?? 0);
  return (
    <section style={s.section} aria-label={t("trendTitle")}>
      <h2 style={s.h2}>{t("trendTitle")}</h2>
      <div style={s.legend}>
        {(["recall", "precision", "citation"] as const).map((k) => (
          <span key={k} style={{ color: COLORS[k] }}>
            ● <span style={{ color: "var(--text-secondary)" }}>{t(`legend.${k}`)}</span>
          </span>
        ))}
      </div>
      <LineChart
        yMin={0}
        yMax={1}
        series={[
          { name: t("legend.recall"), color: COLORS.recall, data: pick("recall") },
          { name: t("legend.precision"), color: COLORS.precision, data: pick("precision") },
          { name: t("legend.citation"), color: COLORS.citation, data: pick("citation_pass_rate") },
        ]}
      />
    </section>
  );
}
