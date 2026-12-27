import { useTranslations } from "next-intl";
import type { RunCostSource as RunCostSourceValue } from "@devdigest/shared";
import { ProvenanceBadge } from "./ProvenanceBadge";
import { s } from "./styles";

/** The source of one run's cost (run history, row detail): "billed", "est.", or "est. · source not
 *  recorded" for a stored run without a source. Nothing when the run's cost is unknown (null). */
export function RunCostSource({ source }: { source: RunCostSourceValue | null }) {
  const t = useTranslations("agentPerformance.provenance");
  if (source === null) return null;
  if (source === "unrecorded") return <span style={s.badge}>{t("runUnrecorded")}</span>;
  return <ProvenanceBadge provenance={source === "provider" ? "billed" : "estimated"} variant="compact" />;
}
