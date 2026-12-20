"use client";

import { useTranslations } from "next-intl";
import type { CiInstallation } from "@devdigest/shared";
import { Button } from "@devdigest/ui";
import { formatLocaleDateTime } from "@/lib/formatters";
import { s } from "./styles";

interface CiInstallationsViewProps {
  installations: CiInstallation[];
  onAddClick: () => void;
}

export function CiInstallationsView({ installations, onAddClick }: CiInstallationsViewProps) {
  const t = useTranslations("ci");
  const activeCount = installations.filter((i) => i.status === "active" || i.status === "manual").length;

  return (
    <div style={s.section}>
      <div style={s.header}>
        <div>
          <div style={s.deploymentLabel}>{t("ciTab.heading")}</div>
          <div style={s.deploymentStatus}>Active in {activeCount} repos</div>
        </div>
        <Button onClick={onAddClick}>{t("ciTab.exportToCi")}</Button>
      </div>

      <div style={s.installationsList}>
        {installations.map((inst) => (
          <div key={inst.id} style={s.installationCard}>
            <div style={s.installationInfo}>
              <div style={s.repoName}>{inst.repo}</div>
              <div style={s.installationMeta}>
                <span style={s.status(inst.status)}>{inst.status}</span>
                <span>v{inst.manifest_version}</span>
              </div>
            </div>
            {inst.last_run && (
              <div style={s.lastRun}>
                Last: {inst.last_run.status} at {formatLocaleDateTime(inst.last_run.ran_at)}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
