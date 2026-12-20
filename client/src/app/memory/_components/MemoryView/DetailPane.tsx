"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { MemoryEntry } from "@devdigest/shared";
import { Button, Icon, IconBtn } from "@devdigest/ui";
import { DocMarkdown } from "@/components/DocMarkdown/DocMarkdown";
import { useArchiveMemory } from "@/lib/hooks/useArchiveMemory";
import { useRestoreMemory } from "@/lib/hooks/useRestoreMemory";
import { useToast } from "@/lib/toast";
import { KIND_STYLE, SCOPE_COLOR } from "./constants";
import { EditForm } from "./EditForm";
import { confidencePct, formatShortDate } from "./helpers";
import { s } from "./styles";

type DetailPaneProps = { entry: MemoryEntry | undefined };

/** The selected entry in full: content, CONFIDENCE / SCOPE / UPDATED, the source contexts, and Edit / Delete (or Restore). */
export function DetailPane({ entry }: DetailPaneProps) {
  const t = useTranslations("memory");
  if (!entry) {
    return (
      <aside style={s.detail} aria-label={t("detail.sourceContexts")}>
        <p style={s.detailEmpty}>{t("detail.select")}</p>
      </aside>
    );
  }
  // Keyed by entry: switching entries leaves edit mode and drops the form's state.
  return <EntryDetail key={entry.id} entry={entry} />;
}

function EntryDetail({ entry }: { entry: MemoryEntry }) {
  const t = useTranslations("memory");
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const archive = useArchiveMemory();
  const restore = useRestoreMemory();
  const kind = KIND_STYLE[entry.kind];
  const KindIcon = Icon[kind.icon];
  const archived = entry.state === "archived";

  return (
    <aside style={s.detail} aria-label={t("detail.sourceContexts")}>
      <div style={s.detailTop}>
        <span style={s.kindPill(kind.color)}>
          <KindIcon size={12} />
          {t(`kind.${entry.kind}`)}
        </span>
        <div style={s.detailActions}>
          {archived ? (
            <Button
              size="sm"
              icon="RefreshCw"
              loading={restore.isPending}
              onClick={() => restore.mutate(entry.id, { onSuccess: () => toast.success(t("detail.restored")) })}
            >
              {t("detail.restore")}
            </Button>
          ) : (
            !editing && (
              <>
                <IconBtn icon="Edit" label={t("detail.edit")} size={26} onClick={() => setEditing(true)} />
                <IconBtn
                  icon="Trash"
                  label={t("detail.delete")}
                  size={26}
                  danger
                  onClick={() =>
                    archive.mutate(entry.id, { onSuccess: () => toast.success(t("detail.deleted")) })
                  }
                />
              </>
            )
          )}
        </div>
      </div>

      {archived && <p style={s.archivedNote}>{t("detail.archivedNote")}</p>}

      {editing ? (
        <EditForm entry={entry} onDone={() => setEditing(false)} />
      ) : (
        <>
          <DocMarkdown>{entry.content}</DocMarkdown>
          <div style={s.stats}>
            <div style={s.statCell}>
              <div style={s.statLabel}>{t("detail.stat.confidence")}</div>
              <div className="tnum" style={s.statValue}>
                {confidencePct(entry.confidence)}%
              </div>
            </div>
            <div style={s.statCell}>
              <div style={s.statLabel}>{t("detail.stat.scope")}</div>
              <div style={{ ...s.statText, fontWeight: 600, textTransform: "capitalize", color: SCOPE_COLOR[entry.scope] }}>
                {t(`scope.${entry.scope}`)}
              </div>
            </div>
            <div style={s.statCell}>
              <div style={s.statLabel}>{t("detail.stat.updated")}</div>
              <div style={s.statText}>{formatShortDate(entry.updated_at)}</div>
            </div>
          </div>
          {entry.repo_full_name && (
            <div className="mono" style={s.statRepo} title={entry.repo_full_name}>
              {entry.repo_full_name}
            </div>
          )}

          <div style={s.sectionLabel}>{t("detail.sourceContexts")}</div>
          {entry.sources.length === 0 ? (
            <p style={s.detailEmpty}>{t("detail.noSources")}</p>
          ) : (
            <ul style={s.sources}>
              {entry.sources.map((source) => (
                <li key={`${source.finding_id ?? ""}|${source.pr ?? ""}|${source.context}`} style={s.source}>
                  {source.pr != null && (
                    <span className="mono" style={s.sourcePr}>
                      {t("detail.prLabel", { pr: source.pr })}
                    </span>
                  )}
                  {source.decision && <span style={s.sourceDecision}>{t(`detail.decision.${source.decision}`)}</span>}
                  <div style={s.sourceContext}>{source.context}</div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </aside>
  );
}
