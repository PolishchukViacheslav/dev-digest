import type React from "react";
import { useId } from "react";
import { CircularScore, Sparkline } from "@devdigest/ui";
import { NO_VALUE } from "@/lib/format";
import { s } from "./styles";

const SPARK_WIDTH = 180;
const SPARK_HEIGHT = 26;

type StatCardProps = {
  /** Upper-case card title, e.g. "TOTAL RUNS (30D)". */
  label: string;
  /** The big figure; omit it to show only `children` (e.g. the most-active agent). */
  value?: React.ReactNode;
  /** Small text after the figure ("s", "%"). */
  suffix?: string;
  /** A change against the previous period: visible `text` in `color`, read out as `description`. */
  delta?: { text: string; color: string; description: string } | null;
  /** Why there is no change to show (e.g. "Not enough history to compare"): a muted "—" with this text on
   *  hover and for screen readers. Used only when `delta` is empty. */
  deltaUnavailable?: string;
  /** A mark beside the figure, e.g. the cost provenance badge. */
  badge?: React.ReactNode;
  /** A trend line; `description` is its text equivalent for screen readers. */
  spark?: { data: number[]; description: string; color?: string } | null;
  /** A score ring (0..100) next to the label. */
  ring?: number | null;
  /** Lines under the figure (denominators, splits). */
  children?: React.ReactNode;
};

/** A KPI tile shared by the agent Stats tab and Agent Performance (design StatBig / PerfSummaryCard). */
export function StatCard({
  label,
  value,
  suffix,
  delta,
  deltaUnavailable,
  badge,
  spark,
  ring,
  children,
}: StatCardProps) {
  const labelId = useId();
  return (
    <article aria-labelledby={labelId} style={s.card}>
      <div style={s.labelRow}>
        <span id={labelId} style={s.label}>
          {label}
        </span>
        {ring != null && <CircularScore score={ring} size={32} stroke={3.5} />}
      </div>
      {value != null && (
        <div style={s.valueRow}>
          <span className="tnum" style={s.value}>
            {value}
            {suffix && <span style={s.suffix}>{suffix}</span>}
          </span>
          {badge}
          {delta ? (
            <>
              <span aria-hidden="true" className="tnum" style={s.delta(delta.color)}>
                {delta.text}
              </span>
              <span className="dd-sr-only">{delta.description}</span>
            </>
          ) : (
            deltaUnavailable && (
              <>
                <span aria-hidden="true" title={deltaUnavailable} style={s.deltaNone}>
                  {NO_VALUE}
                </span>
                <span className="dd-sr-only">{deltaUnavailable}</span>
              </>
            )
          )}
        </div>
      )}
      {spark && spark.data.length > 1 && (
        <figure style={s.spark}>
          <Sparkline data={spark.data} color={spark.color} w={SPARK_WIDTH} h={SPARK_HEIGHT} />
          <figcaption className="dd-sr-only">{spark.description}</figcaption>
        </figure>
      )}
      {children && <div style={s.footer}>{children}</div>}
    </article>
  );
}
