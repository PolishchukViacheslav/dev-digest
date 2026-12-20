import { useTranslations } from "next-intl";
import type { AgentStats } from "@devdigest/shared";
import { s } from "./styles";

type Week = AgentStats["findings_by_week"][number];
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

const total = (w: Week) => w.CRITICAL + w.WARNING + w.SUGGESTION;

/** "Findings by severity": six weekly stacked bars w1…w6, the count of a segment on hover (CI-AC28). */
export function SeverityWeeklyBars({ weeks }: { weeks: Week[] }) {
  const t = useTranslations("agentPerformance.statsTab");
  const max = Math.max(1, ...weeks.map(total));
  const summary = weeks
    .map((w) =>
      t("weekValues", { week: w.label, critical: w.CRITICAL, warning: w.WARNING, suggestion: w.SUGGESTION }),
    )
    .join("; ");

  return (
    <figure style={s.figure}>
      <div style={s.bars} aria-hidden="true">
        {weeks.map((w) => (
          <div key={w.label} style={s.barCol}>
            {STACK.map(({ key, color }) =>
              w[key] > 0 ? (
                <div
                  key={key}
                  title={t("segment", { severity: t(`severity.${key}`), count: w[key] })}
                  style={s.barSeg((w[key] / max) * 100, color)}
                />
              ) : null,
            )}
            <span style={s.barLabel}>{w.label}</span>
          </div>
        ))}
      </div>
      <figcaption className="dd-sr-only">{t("bySeveritySummary", { values: summary })}</figcaption>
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
