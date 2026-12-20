"use client";

import { useTranslations } from "next-intl";
import type { CiFile } from "@devdigest/shared";
import { Button } from "@devdigest/ui";
import { s } from "./styles";

interface PreviewStepProps {
  /** null while the dry run is still generating. */
  files: CiFile[] | null;
  error: Error | null;
  onBack: () => void;
  onNext: () => void;
}

export function PreviewStep({ files, error, onBack, onNext }: PreviewStepProps) {
  const t = useTranslations("ci.exportWizard");

  return (
    <div style={s.step}>
      <div style={s.section}>
        <h3 style={s.label}>{t("filesToCreate")}</h3>
        {error && (
          <div style={errorStyle} role="alert">
            {error.message}
          </div>
        )}
        {!files && !error && <div style={fileSize}>{t("generating")}</div>}
        <div style={filesList}>
          {(files ?? []).map((file) => (
            <div key={file.path} style={fileItem}>
              <div style={filePath}>{file.path}</div>
              <div style={fileSize}>{file.size_bytes} bytes</div>
            </div>
          ))}
        </div>
      </div>

      <div style={s.actions}>
        <Button onClick={onBack}>{t("back")}</Button>
        <Button onClick={onNext} disabled={!files}>
          {t("continue")}
        </Button>
      </div>
    </div>
  );
}

const filesList = {
  display: "flex",
  flexDirection: "column",
  gap: 8,
} as const;

const fileItem = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  padding: "8px 12px",
  backgroundColor: "var(--bg-secondary)",
  borderRadius: 4,
} as const;

const filePath = {
  fontSize: 12,
  fontFamily: "monospace",
  color: "var(--text-primary)",
} as const;

const fileSize = {
  fontSize: 11,
  color: "var(--text-secondary)",
} as const;

const errorStyle = {
  padding: "12px",
  backgroundColor: "var(--crit-bg)",
  color: "var(--crit)",
  borderRadius: 4,
  fontSize: 12,
} as const;
