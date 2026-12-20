"use client";

import { useTranslations } from "next-intl";
import type { CiRefreshResult } from "@devdigest/shared";
import { Icon } from "@devdigest/ui";
import { skippedReasons } from "./helpers";
import { s } from "./styles";

type CiRefreshNoticeProps = {
  /** The last refresh result, or null before the first one finishes. */
  result: CiRefreshResult | null;
  /** The last refresh error (shown instead of the result). */
  error: Error | null;
};

/** What the last CI refresh did: new runs ingested and runs skipped per reason, or why it degraded
 *  or failed (CI-AC19). A polite live region, so screen readers hear it without losing focus. */
export function CiRefreshNotice({ result, error }: CiRefreshNoticeProps) {
  const t = useTranslations("ci.refreshNotice");
  if (!result && !error) return null;

  if (error) {
    return (
      <div aria-live="polite" style={{ ...s.notice, ...s.noticeWarn }}>
        <Icon.AlertTriangle aria-hidden="true" size={14} style={{ ...s.noticeIcon, color: "var(--warn)" }} />
        <span>{t("failed", { message: error.message })}</span>
      </div>
    );
  }
  if (!result) return null;

  const skipped = skippedReasons(result);
  const parts = [t("accepted", { count: result.accepted })];
  if (skipped.length > 0) {
    parts.push(
      t("skipped", { list: skipped.map((r) => t(`reasons.${r.reason}`, { count: r.count })).join(", ") }),
    );
  }
  if (result.degraded) parts.push(t("degraded", { message: result.message ?? t("noDetail") }));

  return (
    <div aria-live="polite" style={result.degraded ? { ...s.notice, ...s.noticeWarn } : s.notice}>
      <Icon.Info aria-hidden="true" size={14} style={{ ...s.noticeIcon, color: "var(--text-muted)" }} />
      <span>{parts.join(" · ")}</span>
    </div>
  );
}
