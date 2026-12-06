/* PickerBody — the picker for one selected repo: header, filter, the attached list (reorderable),
   the documents still available, inherited ones, and the token footer. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, ErrorState, Icon, SelectInput, Skeleton } from "@devdigest/ui";
import type { ProjectDoc, Repo } from "@devdigest/shared";
import { PROJECT_CONTEXT_TOKEN_BUDGET } from "@devdigest/shared";
import { useGetProjectDocs } from "@/lib/hooks/useGetProjectDocs";
import { DetachButton, DocCheck, DocMeta } from "./DocParts";
import { DocPreviewModal } from "./DocPreviewModal";
import { filterAvailable, isAttachable, moveItem, totalTokens } from "./helpers";
import { s } from "./styles";
import type { ProjectDocPickerProps } from "./types";

const LOADING_ROWS = ["a", "b", "c"];

type PickerBodyProps = ProjectDocPickerProps & {
  repoId: string;
  repos: Repo[];
  onRepoChange: (repoId: string) => void;
};

export function PickerBody({
  repoId,
  repos,
  onRepoChange,
  attached,
  onChange,
  inherited = [],
  heading,
  footerNote,
  saveError,
  children,
}: PickerBodyProps) {
  const t = useTranslations("projectContext");
  const docsQuery = useGetProjectDocs(repoId);
  const [filter, setFilter] = React.useState("");
  const [previewPath, setPreviewPath] = React.useState<string | null>(null);
  const [dragPath, setDragPath] = React.useState<string | null>(null);
  const [overPath, setOverPath] = React.useState<string | null>(null);
  const listRef = React.useRef<HTMLOListElement>(null);
  const hintId = React.useId();
  // A handle moved with the keyboard: focus it again once it is rendered at its new place
  // (React may move the focused row's DOM node, which drops focus).
  const refocus = React.useRef<{ path: string; index: number } | null>(null);

  const list = docsQuery.data;
  const docs = list?.docs ?? [];
  const byPath = new Map(docs.map((d) => [d.path, d]));
  const attachedSet = new Set(attached);
  const available = filterAvailable(docs, attachedSet, filter);
  const tokens = totalTokens(docs, attached, inherited);

  React.useEffect(() => {
    const target = refocus.current;
    if (!target || attached.indexOf(target.path) !== target.index) return;
    refocus.current = null;
    const handle = Array.from(
      listRef.current?.querySelectorAll<HTMLElement>("[data-handle-path]") ?? [],
    ).find((el) => el.getAttribute("data-handle-path") === target.path);
    if (handle && document.activeElement !== handle) handle.focus();
  });

  const save = (paths: string[]) => onChange(paths, repoId);
  const attach = (path: string) => save([...attached, path]);
  const detach = (path: string) => save(attached.filter((p) => p !== path));
  const move = (path: string, to: number) => {
    const from = attached.indexOf(path);
    if (from < 0 || to < 0 || to >= attached.length || from === to) return;
    save(moveItem(attached, from, to));
  };
  const onHandleKeyDown = (e: React.KeyboardEvent, path: string, index: number) => {
    const delta = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
    if (!delta) return;
    e.preventDefault();
    const to = index + delta;
    if (to < 0 || to >= attached.length) return;
    refocus.current = { path, index: to };
    move(path, to);
  };
  const endDrag = () => {
    setDragPath(null);
    setOverPath(null);
  };

  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <h2 style={s.h2}>{heading}</h2>
        <span style={s.counter} aria-live="polite">
          {t("picker.attachedCount", { attached: attached.length, total: docs.length })}
        </span>
        <div style={s.repoSelect}>
          <SelectInput
            aria-label={t("picker.repoLabel")}
            value={repoId}
            onChange={onRepoChange}
            options={repos.map((r) => ({ value: r.id, label: r.full_name }))}
          />
        </div>
      </div>
      <p style={s.hint}>{t("picker.orderHint")}</p>

      {saveError && (
        <div role="alert" style={s.error}>
          {t("picker.saveError")}
          {saveError.reasons.length > 0 && (
            <ul style={s.reasons}>
              {saveError.reasons.map((r) => (
                <li key={r.path} className="mono">
                  {t("picker.rejected", { path: r.path, reason: r.reason })}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {docsQuery.isLoading ? (
        <div style={s.loading}>
          {LOADING_ROWS.map((k) => (
            <Skeleton key={k} height={40} />
          ))}
        </div>
      ) : docsQuery.isError ? (
        <ErrorState title={t("picker.loadError")} onRetry={() => docsQuery.refetch()} />
      ) : list?.cloned === false ? (
        <p style={s.muted}>{t("picker.notCloned")}</p>
      ) : (
        <>
          {attached.length > 0 && (
            <>
              <h3 style={s.sectionTitle}>{t("picker.attachedHeading")}</h3>
              <p id={hintId} className="dd-sr-only">
                {t("picker.reorderHint")}
              </p>
              <ol ref={listRef} style={s.list}>
                {attached.map((path, index) => {
                  const doc = byPath.get(path);
                  return (
                    <li
                      key={path}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.effectAllowed = "move";
                        e.dataTransfer.setData("text/plain", path);
                        setDragPath(path);
                      }}
                      onDragOver={(e) => {
                        if (!dragPath) return;
                        e.preventDefault();
                        if (overPath !== path) setOverPath(path);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (dragPath) move(dragPath, index);
                        endDrag();
                      }}
                      onDragEnd={endDrag}
                      style={s.row({
                        attached: true,
                        dropTarget: overPath === path && dragPath !== path,
                        dragging: dragPath === path,
                      })}
                    >
                      <button
                        type="button"
                        data-handle-path={path}
                        aria-label={t("picker.reorderLabel", { path })}
                        aria-describedby={hintId}
                        title={t("picker.reorderHint")}
                        onKeyDown={(e) => onHandleKeyDown(e, path, index)}
                        style={s.handle}
                      >
                        <Icon.Menu aria-hidden="true" size={14} />
                      </button>
                      <AttachedBody
                        path={path}
                        doc={doc}
                        onDetach={() => detach(path)}
                        onPreview={() => setPreviewPath(path)}
                      />
                      <span className="mono" style={s.position}>
                        {t("picker.position", { position: index + 1 })}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </>
          )}

          <h3 style={s.sectionTitle}>{t("picker.availableHeading")}</h3>
          <div className="dd-field" style={s.filter}>
            <Icon.Search aria-hidden="true" size={13} style={s.filterIcon} />
            <input
              type="search"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder={t("picker.filterPlaceholder")}
              aria-label={t("picker.filterLabel")}
              style={s.filterInput}
            />
          </div>
          {available.length === 0 ? (
            <p style={s.muted}>
              {filter.trim()
                ? t("picker.noMatch", { query: filter.trim() })
                : docs.length === 0
                  ? t("picker.empty")
                  : null}
            </p>
          ) : (
            <ul style={s.list}>
              {available.map((doc) => (
                <li key={doc.path} style={s.row({ attached: false, dropTarget: false, dragging: false })}>
                  <span style={s.handleSpacer} />
                  {isAttachable(doc) ? (
                    <DocCheck path={doc.path} checked={false} onChange={() => attach(doc.path)} />
                  ) : (
                    <PlainPath path={doc.path} />
                  )}
                  <DocMeta doc={doc} onPreview={() => setPreviewPath(doc.path)} />
                </li>
              ))}
            </ul>
          )}

          {inherited.length > 0 && (
            <>
              <h3 style={s.sectionTitle}>{t("picker.inheritedHeading")}</h3>
              <ul style={s.list}>
                {inherited.map((item) => {
                  const doc = byPath.get(item.path);
                  return (
                    <li
                      key={`${item.skill_id}:${item.path}`}
                      style={s.row({ attached: false, dropTarget: false, dragging: false })}
                    >
                      <span style={s.handleSpacer} />
                      <PlainPath path={item.path} />
                      {doc && <DocMeta doc={doc} onPreview={() => setPreviewPath(item.path)} />}
                      <span style={s.meta}>{t("picker.inheritedVia", { skill: item.skill_name })}</span>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </>
      )}

      {children}

      <div style={s.footer}>
        <span style={s.tokens}>{t("picker.footerTokens", { tokens: tokens.toLocaleString("en-US") })}</span>
        {tokens > PROJECT_CONTEXT_TOKEN_BUDGET && (
          <p style={s.warning} aria-live="polite">
            {t("picker.overBudget", {
              tokens: tokens.toLocaleString("en-US"),
              budget: PROJECT_CONTEXT_TOKEN_BUDGET.toLocaleString("en-US"),
            })}
          </p>
        )}
        {footerNote && <p style={s.note}>{footerNote}</p>}
      </div>

      {previewPath && (
        <DocPreviewModal repoId={repoId} path={previewPath} onClose={() => setPreviewPath(null)} />
      )}
    </div>
  );
}

function PlainPath({ path }: { path: string }) {
  return (
    <span className="mono" style={{ ...s.path, ...s.pathPlain }}>
      {path}
    </span>
  );
}

/** The middle of an attached row: tick box for a usable document; for a missing or unreadable one, only detach. */
function AttachedBody({
  path,
  doc,
  onDetach,
  onPreview,
}: {
  path: string;
  doc: ProjectDoc | undefined;
  onDetach: () => void;
  onPreview: () => void;
}) {
  const t = useTranslations("projectContext");
  if (doc && isAttachable(doc)) {
    return (
      <>
        <DocCheck path={path} checked onChange={onDetach} />
        <DocMeta doc={doc} onPreview={onPreview} />
      </>
    );
  }
  return (
    <>
      <PlainPath path={path} />
      {doc ? (
        <DocMeta doc={doc} onPreview={onPreview} />
      ) : (
        <span title={t("picker.missingTitle")}>
          <Badge color="var(--warn)" bg="var(--warn-bg)">
            {t("picker.missing")}
          </Badge>
        </span>
      )}
      <DetachButton path={path} onDetach={onDetach} />
    </>
  );
}
