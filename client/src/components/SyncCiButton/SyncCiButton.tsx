/* SyncCiButton — "Sync CI": one POST /ci/refresh per click (ignored while busy), then the stats on
   screen refetch (the mutation invalidates them). Shows the outcome (new CI runs, skipped per reason) or
   the degraded message; a failure shows inline and leaves the figures alone (APD-AC29). */
"use client";

import { useTranslations } from "next-intl";
import type { CiRefreshResult } from "@devdigest/shared";
import { Button } from "@devdigest/ui";
import { useRefreshCi } from "@/lib/hooks/useRefreshCi";
import { s } from "./styles";

export function SyncCiButton() {
  const t = useTranslations("agentPerformance.sync");
  const refresh = useRefreshCi();
  const { data, error, isPending } = refresh;
  const errorText = error ? t("error", { message: error.message }) : undefined;
  const outcome = data ? outcomeText(data, t) : undefined;

  return (
    <span style={s.root}>
      <Button
        kind="secondary"
        size="sm"
        icon="RefreshCw"
        loading={isPending}
        aria-busy={isPending}
        onClick={() => {
          if (!isPending) refresh.mutate();
        }}
      >
        {isPending ? t("busy") : t("button")}
      </Button>
      {isPending ? null : error ? (
        <span role="alert" style={s.error} title={errorText}>
          {errorText}
        </span>
      ) : data ? (
        <span role="status" style={s.outcome} title={outcome}>
          {outcome}
        </span>
      ) : null}
    </span>
  );
}

type Translate = ReturnType<typeof useTranslations<"agentPerformance.sync">>;

function outcomeText(result: CiRefreshResult, t: Translate): string {
  if (result.degraded && result.message) return t("degraded", { message: result.message });
  const { rejected, artifact_missing, artifact_expired, github_error } = result.skipped;
  const line = t("result", { count: result.accepted });
  if (rejected + artifact_missing + artifact_expired + github_error === 0) return line;
  return `${line} · ${t("skipped", {
    rejected,
    missing: artifact_missing,
    expired: artifact_expired,
    github: github_error,
  })}`;
}
