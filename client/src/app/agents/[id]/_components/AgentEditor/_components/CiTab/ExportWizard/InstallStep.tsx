"use client";

import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { s } from "./styles";

interface InstallStepProps {
  action: "open_pr" | "zip";
  setAction: (action: "open_pr" | "zip") => void;
  onInstall: () => void;
  onBack: () => void;
  isLoading: boolean;
  error: Error | null;
}

export function InstallStep({ action, setAction, onInstall, onBack, isLoading, error }: InstallStepProps) {
  const t = useTranslations("ci.exportWizard");

  const checkboxLabel = {
    display: "flex",
    alignItems: "center",
    gap: 8,
    fontSize: 13,
    cursor: "pointer",
  } as const;

  return (
    <div style={s.step}>
      <div style={s.section}>
        <label style={s.label}>Installation Method</label>
        <label style={checkboxLabel}>
          <input
            type="radio"
            name="action"
            checked={action === "open_pr"}
            onChange={() => setAction("open_pr")}
          />
          {t("installCardTitle")}
        </label>
        <label style={checkboxLabel}>
          <input type="radio" name="action" checked={action === "zip"} onChange={() => setAction("zip")} />
          Download as ZIP
        </label>
      </div>

      {error && (
        <div style={errorStyle} role="alert">
          {error.message}
        </div>
      )}

      <div style={s.actions}>
        <Button onClick={onBack}>{t("back")}</Button>
        <Button onClick={onInstall} disabled={isLoading}>
          {isLoading ? t("installing") : t("install")}
        </Button>
      </div>
    </div>
  );
}

const errorStyle = {
  padding: "12px",
  backgroundColor: "var(--crit-bg)",
  color: "var(--crit)",
  borderRadius: 4,
  fontSize: 12,
} as const;
