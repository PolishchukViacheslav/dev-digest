import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import type { CostSummary } from "@devdigest/shared";
import { formatUsd } from "@/lib/agentStats";
import { provenanceOfSummary } from "./helpers";
import { ProvenanceBadge } from "./ProvenanceBadge";
import { s } from "./styles";

type CostProvenanceProps = {
  summary: CostSummary;
  /** `full`: badge, billed / estimated split, source-not-recorded count and the explanation button.
   *  `compact` (table cells): only "billed" / "est.". */
  variant?: "full" | "compact";
};

/** Where the cost of a slice of runs came from (APD-AC21): "billed" when the provider reported all of
 *  it, otherwise "estimated" with the billed / estimated amounts when mixed and the number of runs
 *  whose source was not recorded. Renders nothing when no run has a known cost. */
export function CostProvenance({ summary, variant = "full" }: CostProvenanceProps) {
  const provenance = provenanceOfSummary(summary);
  if (provenance === null) return null;
  if (variant === "compact") return <ProvenanceBadge provenance={provenance} variant="compact" />;
  return <FullCostProvenance summary={summary} provenance={provenance} />;
}

function FullCostProvenance({
  summary,
  provenance,
}: {
  summary: CostSummary;
  provenance: NonNullable<ReturnType<typeof provenanceOfSummary>>;
}) {
  const t = useTranslations("agentPerformance.provenance");
  const tipId = useId();
  const [open, setOpen] = useState(false);
  return (
    <span style={s.row}>
      <ProvenanceBadge provenance={provenance} />
      {summary.basis === "mixed" && (
        <span className="tnum" style={s.detail}>
          {t("split", { billed: formatUsd(summary.billed_usd), estimated: formatUsd(summary.estimated_usd) })}
        </span>
      )}
      {summary.runs_source_unrecorded > 0 && (
        <span className="tnum" style={s.detail}>
          {t("unrecorded", { count: summary.runs_source_unrecorded })}
        </span>
      )}
      <span style={s.infoWrap}>
        <button
          type="button"
          aria-label={t("info")}
          aria-describedby={tipId}
          style={s.infoButton}
          onMouseEnter={() => setOpen(true)}
          onMouseLeave={() => setOpen(false)}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setOpen(false);
          }}
        >
          i
        </button>
        <span id={tipId} role="tooltip" style={open ? s.tip : s.tipHidden}>
          {t("explain")}
        </span>
      </span>
    </span>
  );
}
