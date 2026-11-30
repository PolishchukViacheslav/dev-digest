/* VersionRow — one entry of the version history: number, message, date, Current badge,
   a Diff toggle against the version before it, and Restore. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button } from "@devdigest/ui";
import type { SkillVersion } from "@devdigest/shared";
import { useFormatTimestamp } from "@/lib/hooks/useFormatTimestamp";
import { LineDiff } from "./LineDiff";
import { s } from "./styles";

export function VersionRow({
  version,
  previous,
  isCurrent,
  restoring,
  onRestore,
}: {
  version: SkillVersion;
  /** The version just before this one (for the diff); none for the first. */
  previous?: SkillVersion;
  isCurrent: boolean;
  restoring: boolean;
  onRestore: () => void;
}) {
  const t = useTranslations("skills");
  const formatTimestamp = useFormatTimestamp();
  const [diffOpen, setDiffOpen] = React.useState(false);
  const diffId = React.useId();
  return (
    <li style={s.row}>
      <div style={s.rowHead}>
        <span className="mono" style={s.version}>
          {t("detail.version", { version: version.version })}
        </span>
        <span style={s.message}>
          {version.message || <span style={s.noMessage}>{t("detail.editor.versions.noMessage")}</span>}
        </span>
        <time dateTime={version.created_at} style={s.date}>
          {formatTimestamp(version.created_at)}
        </time>
        {isCurrent && (
          <Badge color="var(--accent)" bg="var(--accent-bg)">
            {t("detail.editor.versions.current")}
          </Badge>
        )}
        {previous && (
          <Button
            kind="ghost"
            size="sm"
            aria-expanded={diffOpen}
            aria-controls={diffOpen ? diffId : undefined}
            onClick={() => setDiffOpen((open) => !open)}
          >
            {diffOpen ? t("detail.editor.versions.hideDiff") : t("detail.editor.versions.diff")}
          </Button>
        )}
        {!isCurrent && (
          <Button kind="secondary" size="sm" icon="History" onClick={onRestore} disabled={restoring}>
            {t("detail.editor.versions.restore")}
          </Button>
        )}
      </div>
      {diffOpen && previous && (
        <LineDiff
          id={diffId}
          label={t("detail.editor.versions.diffLabel", {
            version: version.version,
            previous: previous.version,
          })}
          oldText={previous.body}
          newText={version.body}
        />
      )}
    </li>
  );
}
