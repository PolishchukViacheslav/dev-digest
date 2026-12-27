import { useTranslations } from "next-intl";
import { Skeleton } from "@devdigest/ui";
import { SKELETON_CARDS, SKELETON_DONUTS, SKELETON_ROWS } from "./constants";
import { s } from "./styles";

/** Placeholders for the cards, table and donuts while the window's stats load (first load, a changed
 *  window, Retry). Shows no figure, so numbers of an earlier window never stay on screen (APD-AC23). */
export function PerformanceSkeleton() {
  const t = useTranslations("agentPerformance.page");
  return (
    <div role="status" aria-label={t("loading")} style={s.skeletons}>
      <div style={s.skeletonCards}>
        {SKELETON_CARDS.map((key) => (
          <Skeleton key={key} height={110} />
        ))}
      </div>
      <div style={s.skeletonRows}>
        {SKELETON_ROWS.map((key) => (
          <Skeleton key={key} height={38} />
        ))}
      </div>
      <div style={s.costGrid}>
        {SKELETON_DONUTS.map((key) => (
          <Skeleton key={key} height={150} />
        ))}
      </div>
    </div>
  );
}
