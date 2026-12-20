"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { Agent } from "@devdigest/shared";
import { useGetCiInstallations } from "../../../../../../../lib/hooks/useGetCiInstallations";
import { useGetCiRuns } from "../../../../../../../lib/hooks/useGetCiRuns";
import { CiRunsTable } from "../../../../../../../components/CiRunsTable";
import { EmptyState } from "@devdigest/ui";
import { ExportWizard } from "./ExportWizard/ExportWizard";
import { CiInstallationsView } from "./CiInstallationsView/CiInstallationsView";
import { s } from "./styles";

/** CI tab — shows CI installations and recent runs. */
export function CiTab({ agent }: { agent: Agent }) {
  const t = useTranslations("ci");
  const [showWizard, setShowWizard] = React.useState(false);

  const { data: installations } = useGetCiInstallations(agent.id);
  const { data: runs } = useGetCiRuns({ agent: agent.id, limit: 20 });

  const hasInstallations = installations && installations.length > 0;

  if (!hasInstallations) {
    return (
      <div style={s.wrap}>
        <div style={s.header}>
          <h2 style={s.h2}>{t("ciTab.heading")}</h2>
          <p style={s.subtitle}>{t("ciTab.subtitle")}</p>
        </div>

        <EmptyState icon="Workflow" title={t("ciTab.empty")} />
        <div style={s.emptyAction}>
          <button onClick={() => setShowWizard(true)} style={s.addButton}>
            {t("ciTab.exportToCi")}
          </button>
        </div>

        {showWizard && <ExportWizard agent={agent} onClose={() => setShowWizard(false)} />}
      </div>
    );
  }

  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <h2 style={s.h2}>{t("ciTab.heading")}</h2>
        <p style={s.subtitle}>{t("ciTab.subtitle")}</p>
      </div>

      <CiInstallationsView installations={installations} onAddClick={() => setShowWizard(true)} />

      {runs && runs.length > 0 && (
        <div style={s.section}>
          <h3 style={s.h3}>Recent Runs</h3>
          <CiRunsTable runs={runs} />
        </div>
      )}

      {showWizard && <ExportWizard agent={agent} onClose={() => setShowWizard(false)} />}
    </div>
  );
}
