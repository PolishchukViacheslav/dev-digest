"use client";

import { useTranslations } from "next-intl";
import type { EvalCallout } from "@devdigest/shared";
import { s } from "./styles";

const METRIC_KEY = { recall: "recall", precision: "precision", citation_pass_rate: "citation" } as const;

/** Regression callout from the server's Callout rule; names cases only when their outcome changed. */
export function CalloutBanner({ callout }: { callout: EvalCallout }) {
  const t = useTranslations("eval.agentPage.callout");
  const tm = useTranslations("eval.common.metrics");
  const tcase = useTranslations("eval.common.outcome");
  const pts = Math.abs(Math.round(callout.delta_pts));
  const params = {
    metric: tm(METRIC_KEY[callout.metric]),
    pts,
    base: callout.base_version,
    head: callout.head_version,
  };
  const cases = callout.transitions
    .map((c) => `${c.case_name} (${tcase(c.from)} → ${tcase(c.to)})`)
    .join(", ");
  return (
    <div role="status" style={s.callout}>
      <span>
        <span aria-hidden="true">{callout.delta_pts < 0 ? "▼ " : "▲ "}</span>
        <strong>{callout.delta_pts < 0 ? t("down", params) : t("up", params)}</strong>
      </span>
      {cases && <span style={s.muted}>{t("casesChanged", { cases })}</span>}
    </div>
  );
}
