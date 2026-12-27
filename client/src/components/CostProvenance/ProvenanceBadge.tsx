import { useTranslations } from "next-intl";
import type { Provenance } from "./helpers";
import { s } from "./styles";

type ProvenanceBadgeProps = {
  provenance: Provenance;
  /** `full`: "billed" / "estimated"; `compact` (table cells, row detail, run history): "billed" / "est.". */
  variant?: "full" | "compact";
};

/** The "billed" or "estimated" mark next to a cost figure (APD-AC21). */
export function ProvenanceBadge({ provenance, variant = "full" }: ProvenanceBadgeProps) {
  const t = useTranslations("agentPerformance.provenance");
  const text =
    provenance === "billed" ? t("billed") : variant === "compact" ? t("estimatedShort") : t("estimated");
  return <span style={s.badge}>{text}</span>;
}
