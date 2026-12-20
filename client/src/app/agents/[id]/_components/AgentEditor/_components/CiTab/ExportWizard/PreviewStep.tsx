"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { CiFile } from "@devdigest/shared";
import { Badge, Icon } from "@devdigest/ui";
import { EditsReplacedNotice } from "./EditsReplacedNotice";
import { formatBytes } from "./helpers";
import { s } from "./styles";

type PreviewStepProps = {
  /** null while the files are generated. */
  files: CiFile[] | null;
  error: Error | null;
  /** The file shown on the right (the CI file by default). */
  selected: CiFile | null;
  /** The CI file as the user edited it, or null for the generated one. */
  ciFileEdit: string | null;
  editsReplaced: boolean;
  onSelect: (path: string) => void;
  onEditCiFile: (contents: string) => void;
};

/** Step 2: "FILES TO CREATE" with the selected file's own content. Only the CI file is "editable";
 *  the manifest, skills and memory are read-only and runner files show their size only (CI-AC3).
 *  A one-line notice says that memory.jsonl is published with the repository. */
export function PreviewStep({
  files,
  error,
  selected,
  ciFileEdit,
  editsReplaced,
  onSelect,
  onEditCiFile,
}: PreviewStepProps) {
  const t = useTranslations("ci.exportWizard");
  const labelId = React.useId();

  if (error) {
    return (
      <div role="alert" style={s.error}>
        {t("preview.error", { message: error.message })}
      </div>
    );
  }
  if (!files) {
    return (
      <p aria-live="polite" style={s.paneNote}>
        {t("preview.generating")}
      </p>
    );
  }

  return (
    <div>
      {editsReplaced && <EditsReplacedNotice spaced />}
      {files.some((f) => f.kind === "memory") && (
        <p style={s.memoryNotice}>
          <Icon.Info aria-hidden="true" size={14} style={s.memoryNoticeIcon} />
          <span>{t("preview.memoryPublished")}</span>
        </p>
      )}
      <div style={s.preview}>
        <div style={s.tree}>
          <div id={labelId} style={s.treeLabel}>
            {t("preview.filesToCreate")}
          </div>
          <ul aria-labelledby={labelId} style={s.treeList}>
            {files.map((file) => {
              const on = file.path === selected?.path;
              return (
                <li key={file.path}>
                  <button
                    type="button"
                    aria-pressed={on}
                    title={file.path}
                    onClick={() => onSelect(file.path)}
                    style={on ? { ...s.treeRow, ...s.treeRowOn } : s.treeRow}
                  >
                    <Icon.FileText aria-hidden="true" size={13} style={on ? s.treeIconOn : s.treeIcon} />
                    <span className="mono" style={s.treePath}>
                      {file.path}
                    </span>
                    {file.kind === "runner" && <span style={s.treeSize}>{formatBytes(file.size_bytes)}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
        {selected && <FilePane file={selected} ciFileEdit={ciFileEdit} onEditCiFile={onEditCiFile} />}
      </div>
    </div>
  );
}

function FilePane({
  file,
  ciFileEdit,
  onEditCiFile,
}: {
  file: CiFile;
  ciFileEdit: string | null;
  onEditCiFile: (contents: string) => void;
}) {
  const t = useTranslations("ci.exportWizard");
  const editable = file.kind === "ci_file";

  return (
    <div style={s.pane}>
      <div style={s.paneHead}>
        <span className="mono" style={s.panePath}>
          {file.path}
        </span>
        {editable ? (
          <Badge color="var(--text-muted)" icon="Edit">
            {t("preview.editable")}
          </Badge>
        ) : (
          <Badge color="var(--text-muted)" icon="Lock">
            {t("preview.readOnly")}
          </Badge>
        )}
      </div>
      {editable ? (
        <textarea
          className="mono"
          aria-label={t("preview.editorLabel", { path: file.path })}
          spellCheck={false}
          value={ciFileEdit ?? file.contents ?? ""}
          onChange={(e) => onEditCiFile(e.target.value)}
          style={s.editor}
        />
      ) : file.contents === null ? (
        <p style={s.paneNote}>{t("preview.runnerNote", { size: formatBytes(file.size_bytes) })}</p>
      ) : (
        <pre className="mono" style={s.code}>
          {file.contents}
        </pre>
      )}
    </div>
  );
}
