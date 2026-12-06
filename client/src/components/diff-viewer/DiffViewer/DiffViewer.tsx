/* DiffViewer — basic GitHub-style unified diff viewer. Renders real PrFile.patch
   (unified-diff text from the F1 API) as a list of collapsible FileCards.
   Optional inline comments (Files changed tab): hover a line → "+" → comment,
   posted live to GitHub; existing GitHub review comments render inline. */
"use client";

import { useTranslations } from "next-intl";
import type { PrFile } from "@/lib/types";
import type { DiffCommentApi } from "../comments";
import { s } from "../styles";
import { FileCard } from "../FileCard/FileCard";
import type { DiffFindingsApi } from "../findings";

export function DiffViewer({
  files,
  commenting,
  findings,
}: {
  files: PrFile[];
  commenting?: DiffCommentApi;
  findings?: DiffFindingsApi;
}) {
  const t = useTranslations("shell");
  if (!files || files.length === 0) {
    return <div style={s.empty}>{t("diffViewer.noChangedFiles")}</div>;
  }
  return (
    <div style={s.list}>
      {/* Keyed by path: a FileCard holds open/closed state and comment drafts, which
          must stay with their file when a refetch adds, drops or reorders files. */}
      {files.map((f) => (
        <FileCard key={f.path} file={f} commenting={commenting} findings={findings} />
      ))}
    </div>
  );
}
