"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { Agent, CiTarget } from "@devdigest/shared";
import { Badge, Button, EmptyState, ErrorState, Icon, Skeleton } from "@devdigest/ui";
import { CiRefreshNotice } from "@/components/CiRunsTable/CiRefreshNotice";
import { CiRunsTable } from "@/components/CiRunsTable/CiRunsTable";
import { CiRunsTableSkeleton } from "@/components/CiRunsTable/CiRunsTableSkeleton";
import { RunTraceSlot } from "@/components/RunTraceSlot/RunTraceSlot";
import { useGetCiInstallations } from "@/lib/hooks/useGetCiInstallations";
import { useGetCiRuns } from "@/lib/hooks/useGetCiRuns";
import { useRefreshCi } from "@/lib/hooks/useRefreshCi";
import { ExportWizard } from "./ExportWizard/ExportWizard";
import { FailOnCard } from "./FailOnCard";
import { InstallationRow } from "./InstallationRow";
import { HISTORY_LIMIT } from "./constants";
import { activeInstallCount, updateTarget } from "./helpers";
import { s } from "./styles";

/** Open wizard: `preset` is the installation "Update CI config" re-exports, or null for a new export. */
type WizardState = { preset: { repo: string; target: CiTarget } | null };

/** Agent editor › CI: where the agent runs in CI, its "Fail CI on" gate and its CI run history.
 *  Opening the tab refreshes CI results once (decision Q13). */
export function CiTab({ agent }: { agent: Agent }) {
  const t = useTranslations("ci");
  const installations = useGetCiInstallations(agent.id);
  const refresh = useRefreshCi();
  const [wizard, setWizard] = React.useState<WizardState | null>(null);
  useRefreshOnce(refresh.mutate);

  const list = installations.data ?? [];
  const openWizard = (preset: WizardState["preset"] = null) => setWizard({ preset });

  let content: React.ReactNode;
  if (installations.isLoading) {
    content = (
      <div role="status" aria-label={t("ciTab.loading")} style={s.skeleton}>
        <Skeleton height={24} width={260} />
        <Skeleton height={56} />
        <Skeleton height={48} />
      </div>
    );
  } else if (installations.isError) {
    content = (
      <ErrorState
        title={t("ciTab.loadError")}
        body={installations.error.message}
        onRetry={() => installations.refetch()}
      />
    );
  } else if (list.length === 0) {
    content = (
      <div style={s.empty}>
        <EmptyState
          icon="Workflow"
          title={t("ciTab.emptyTitle")}
          body={t("ciTab.emptyBody")}
          cta={t("ciTab.addToCi")}
          onCta={() => openWizard()}
        />
      </div>
    );
  } else {
    const active = activeInstallCount(list);
    const now = Date.now();
    content = (
      <>
        <div style={s.top}>
          <div style={s.header}>
            <h2 style={s.h2}>{t("ciTab.heading")}</h2>
            <Badge
              color={active > 0 ? "var(--ok)" : "var(--text-secondary)"}
              bg={active > 0 ? "var(--ok-bg)" : "var(--bg-hover)"}
              dot
            >
              {t("ciTab.activeIn", { count: active })}
            </Badge>
            <div style={s.headerActions}>
              <Button
                kind="secondary"
                size="sm"
                icon="RefreshCw"
                onClick={() => openWizard(updateTarget(list))}
              >
                {t("ciTab.updateConfig")}
              </Button>
              <Button kind="primary" size="sm" icon="Plus" onClick={() => openWizard()}>
                {t("ciTab.addToCi")}
              </Button>
            </div>
          </div>
          <div style={s.notice}>
            <CiRefreshNotice result={refresh.data ?? null} error={refresh.error} />
          </div>
          <FailOnCard agent={agent} />
          <ul aria-label={t("ciTab.installationsLabel")} style={s.list}>
            {list.map((installation) => (
              <InstallationRow key={installation.id} installation={installation} now={now} />
            ))}
          </ul>
          <button type="button" style={s.addRepo} onClick={() => openWizard()}>
            <Icon.Plus aria-hidden="true" size={15} />
            {t("ciTab.addRepository")}
          </button>
        </div>
        <CiRunHistory agentId={agent.id} />
      </>
    );
  }

  return (
    <div style={s.wrap}>
      {content}
      {/* Kept at one place in the tree: an install that turns the empty state into the list must not
          remount the wizard, which then shows its result. */}
      {wizard && <ExportWizard agent={agent} preset={wizard.preset} onClose={() => setWizard(null)} />}
      {/* "Trace" in the run history opens the run's trace here (`?trace=`). */}
      <RunTraceSlot />
    </div>
  );
}

/** The agent's 20 newest CI runs (CI-AC22). */
function CiRunHistory({ agentId }: { agentId: string }) {
  const t = useTranslations("ci");
  const headingId = React.useId();
  const runs = useGetCiRuns({ agent: agentId, limit: HISTORY_LIMIT });
  const rows = runs.data ?? [];

  return (
    <section aria-labelledby={headingId} style={s.history}>
      <h3 id={headingId} style={s.h3}>
        {t("ciTab.history")}
      </h3>
      {runs.isLoading ? (
        <CiRunsTableSkeleton rows={3} />
      ) : runs.isError ? (
        <ErrorState title={t("runs.loadError")} body={runs.error.message} onRetry={() => runs.refetch()} />
      ) : rows.length === 0 ? (
        <p style={s.historyEmpty}>{t("ciTab.historyEmpty")}</p>
      ) : (
        <CiRunsTable runs={rows} showAgent={false} />
      )}
    </section>
  );
}

/** Calls `mutate` once when the tab opens (Strict Mode runs effects twice in development). */
function useRefreshOnce(mutate: () => void) {
  const started = React.useRef(false);
  React.useEffect(() => {
    if (started.current) return;
    started.current = true;
    mutate();
  }, [mutate]);
}
