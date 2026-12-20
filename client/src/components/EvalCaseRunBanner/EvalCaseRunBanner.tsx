/* EvalCaseRunBanner — one line about a case run: running, a failed call, or the outcome
   ("Last run passed · expected ≥ 1 finding at src/config.ts:12, got 1 · 1.8s · $0.02"). Outcome text,
   icon and colour always agree, so the colour is never the only signal. */
"use client";

import type React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import { expectedValues, formatCaseCost, formatCaseDuration } from "@/lib/evalFormat";
import { evalErrorText } from "@/lib/evalErrors";
import { NO_VALUE } from "@/lib/format";
import { CASE_STATUS_TONE } from "./constants";
import type { EvalCaseRunView } from "./helpers";
import { s } from "./styles";

const strong = (chunks: React.ReactNode) => <strong style={s.strong}>{chunks}</strong>;

export function EvalCaseRunBanner({ view }: { view: EvalCaseRunView }) {
  const t = useTranslations("eval");

  if (view.state === "running") {
    return (
      <div role="status" style={s.banner}>
        <Icon.RefreshCw aria-hidden="true" size={15} style={s.spin} />
        <span style={s.text}>{t("banner.running")}</span>
      </div>
    );
  }

  if (view.state === "error") {
    const err = evalErrorText(view.error);
    const message = t(`errors.${err.key}`, { field: err.field, message: err.message });
    return (
      <div
        role="alert"
        style={{ ...s.banner, color: "var(--crit)", borderColor: "var(--crit)", background: "var(--crit-bg)" }}
      >
        <Icon.XCircle aria-hidden="true" size={15} style={s.icon} />
        <span style={s.text}>{t.rich("banner.error", { message, strong })}</span>
      </div>
    );
  }

  const { outcome } = view;
  const tone = CASE_STATUS_TONE[outcome.status];
  const StatusIcon = Icon[tone.icon];
  const body =
    outcome.status === "errored"
      ? t.rich("banner.errored", {
          reason: outcome.error ? t(`common.errorReason.${outcome.error}`) : NO_VALUE,
          strong,
        })
      : t.rich("banner.result", {
          status: outcome.status,
          expected: t(`common.expected.${outcome.expectation.type}`, expectedValues(outcome.expectation, outcome.got)),
          duration: formatCaseDuration(outcome.durationMs),
          cost: formatCaseCost(outcome.costUsd),
          strong,
        });

  return (
    <div style={{ ...s.banner, borderColor: tone.color, background: tone.bg }}>
      <StatusIcon aria-hidden="true" size={15} style={{ ...s.icon, color: tone.color }} />
      <span style={s.text}>{body}</span>
    </div>
  );
}
