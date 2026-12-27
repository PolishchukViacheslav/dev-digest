import { useTranslations } from "next-intl";
import { s } from "./styles";

/** "<n> runs without cost": runs left out of every cost total and average (APD-AC22). Hidden at 0. */
export function RunsWithoutCost({ count }: { count: number }) {
  const t = useTranslations("agentPerformance.provenance");
  if (count <= 0) return null;
  return (
    <span className="tnum" style={s.detail}>
      {t("withoutCost", { count })}
    </span>
  );
}
