"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { EmptyState, IconBtn, Skeleton } from "@devdigest/ui";
import type { ProjectDoc, ProjectDocList } from "@devdigest/shared";
import { DocTypeBadge } from "@/components/DocTypeBadge/DocTypeBadge";
import { filterDocsByPath } from "@/lib/projectDocs";
import { s } from "./styles";

type DocListProps = {
  list: ProjectDocList | undefined;
  isLoading: boolean;
  isError: boolean;
  selectedPath: string | null;
  onSelect: (path: string) => void;
  onRefresh: () => void;
};

export function DocList({ list, isLoading, isError, selectedPath, onSelect, onRefresh }: DocListProps) {
  const t = useTranslations("projectContext");
  const [query, setQuery] = useState("");
  const shown = list ? filterDocsByPath(list.docs, query) : [];

  return (
    <aside style={s.listPane}>
      <div style={s.listHeader}>
        <div style={s.headerTop}>
          <h1 style={s.eyebrow}>{t("page.title")}</h1>
          <IconBtn icon="RefreshCw" label={t("page.refresh")} onClick={onRefresh} />
        </div>
        {list && (
          <span style={s.pattern} title={t("page.pattern")}>
            {list.pattern}
          </span>
        )}
        {list?.cloned && list.docs.length > 0 && (
          <input
            type="search"
            aria-label={t("page.filterLabel")}
            placeholder={t("page.filterPlaceholder")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="mono"
            style={{
              padding: "8px 10px",
              borderRadius: 7,
              border: "1px solid var(--border-strong)",
              background: "var(--bg-elevated)",
              color: "var(--text-primary)",
              fontSize: 12.5,
            }}
          />
        )}
      </div>

      {isLoading ? (
        <div style={s.skeletons} aria-busy="true">
          {["a", "b", "c", "d", "e"].map((k) => (
            <Skeleton key={k} height={34} />
          ))}
        </div>
      ) : isError || !list ? null : !list.cloned ? (
        <EmptyState icon="FileText" title={t("page.notCloned.title")} body={t("page.notCloned.body")} />
      ) : list.docs.length === 0 ? (
        <EmptyState
          icon="FileText"
          title={t("page.empty.title")}
          body={t("page.empty.body", { pattern: list.pattern })}
        />
      ) : shown.length === 0 ? (
        <p style={s.hint}>{t("page.noMatch", { query: query.trim() })}</p>
      ) : (
        <ul aria-label={t("page.listLabel")} style={s.list}>
          {shown.map((doc) => (
            <li key={doc.path}>
              <DocRow doc={doc} active={doc.path === selectedPath} onSelect={onSelect} />
            </li>
          ))}
        </ul>
      )}

      {list?.cloned && list.docs.length > 0 && (
        <footer style={s.footer}>
          {list.truncated && (
            <p style={{ ...s.notice, margin: 0 }}>
              {t("page.truncated", {
                shown: list.docs.length,
                total: list.total_files.toLocaleString("en-US"),
              })}
            </p>
          )}
          <span>
            {t("page.footer", {
              files: list.total_files.toLocaleString("en-US"),
              tokens: list.total_tokens.toLocaleString("en-US"),
            })}
          </span>
        </footer>
      )}
    </aside>
  );
}

function DocRow({
  doc,
  active,
  onSelect,
}: {
  doc: ProjectDoc;
  active: boolean;
  onSelect: (path: string) => void;
}) {
  const t = useTranslations("projectContext");
  const blocked = doc.status !== "ok";
  return (
    <button
      type="button"
      disabled={blocked}
      aria-current={active ? "true" : undefined}
      onClick={() => onSelect(doc.path)}
      style={{ ...s.row, ...(active ? s.rowActive : {}), ...(blocked ? s.rowDisabled : {}) }}
    >
      <span style={s.rowPath}>{doc.path}</span>
      <span style={s.rowMeta}>
        <DocTypeBadge type={doc.type} />
        {doc.status === "too_large" && <span>{t("doc.tooLarge")}</span>}
        {doc.status === "unreadable" && <span>{t("doc.unreadable")}</span>}
        {doc.status === "ok" && doc.tokens !== null && <span>{t("doc.tokens", { count: doc.tokens })}</span>}
      </span>
    </button>
  );
}
