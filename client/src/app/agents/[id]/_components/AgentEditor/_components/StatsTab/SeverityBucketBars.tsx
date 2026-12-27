import { useTranslations } from "next-intl";
import type { AgentStats } from "@devdigest/shared";
import { bucketLabel, bucketRange, bucketTotal } from "./helpers";
import { s } from "./styles";

type SeverityKey = "CRITICAL" | "WARNING" | "SUGGESTION";

/** Bottom-up stacking order and colours (design §9: suggestion, warning, critical). */
const STACK: ReadonlyArray<{ key: SeverityKey; color: string }> = [
  { key: "SUGGESTION", color: "var(--sugg)" },
  { key: "WARNING", color: "var(--warn)" },
  { key: "CRITICAL", color: "var(--crit)" },
];
const LEGEND: readonly SeverityKey[] = ["CRITICAL", "WARNING", "SUGGESTION"];
const COLOR: Record<SeverityKey, string> = {
  CRITICAL: "var(--crit)",
  WARNING: "var(--warn)",
  SUGGESTION: "var(--sugg)",
};

type SeverityBucketBarsProps = {
  buckets: AgentStats["findings_by_bucket"];
  unit: AgentStats["window"]["series_unit"];
};

/** "Findings by severity": six equal parts of the window as stacked bars (h1…h6, d1…d6 or w1…w6). The part
 *  containing now reads "in progress", parts after now are empty and read "upcoming"; each part's range and
 *  counts are in its hover text and in the caption for screen readers (APD-AC19). */
export function SeverityBucketBars({ buckets, unit }: SeverityBucketBarsProps) {
  const t = useTranslations("agentPerformance.statsTab");
  const max = Math.max(1, ...buckets.map(bucketTotal));
  const total = buckets.reduce((sum, b) => sum + bucketTotal(b), 0);

  const parts = buckets.map((b, i) => {
    const label = bucketLabel(unit, i);
    const range = bucketRange(b, unit);
    const state = b.in_progress ? t("inProgress") : b.upcoming ? t("upcoming") : null;
    const values = t("bucketValues", {
      label,
      range,
      critical: b.CRITICAL,
      warning: b.WARNING,
      suggestion: b.SUGGESTION,
    });
    return { b, label, range, state, values: state ? `${values} (${state})` : values };
  });

  return (
    <figure style={s.figure}>
      <p style={s.caption}>{t("findingsInPeriod", { count: total })}</p>
      <div style={s.bars}>
        {parts.map(({ b, label, state, values }) => (
          <div key={label} style={s.barCol} title={values}>
            <div style={s.barStack}>
              {STACK.map(({ key, color }) =>
                b[key] > 0 ? (
                  <div
                    key={key}
                    title={t("segment", { severity: t(`severity.${key}`), count: b[key] })}
                    style={s.barSeg((b[key] / max) * 100, color)}
                  />
                ) : null,
              )}
              {b.upcoming && <div aria-hidden="true" style={s.barUpcoming} />}
            </div>
            <span style={s.barLabel}>{label}</span>
            <span style={s.barState}>{state ?? " "}</span>
          </div>
        ))}
      </div>
      <figcaption className="dd-sr-only">{parts.map((p) => p.values).join("; ")}</figcaption>
      <div style={s.legend}>
        {LEGEND.map((key) => (
          <span key={key} style={s.legendItem}>
            <span aria-hidden="true" style={s.swatch(COLOR[key])} />
            {t(`severity.${key}`)}
          </span>
        ))}
      </div>
    </figure>
  );
}
