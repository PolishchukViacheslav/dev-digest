/* DocPreviewModal — read-only preview of one repository document in a dialog. */
"use client";

import { useTranslations } from "next-intl";
import { ErrorState, Modal, Skeleton } from "@devdigest/ui";
import { ApiError } from "@/lib/api";
import { useGetProjectDocContent } from "@/lib/hooks/useGetProjectDocContent";
import { DocMarkdown } from "@/components/DocMarkdown/DocMarkdown";
import { s } from "./styles";

export function DocPreviewModal({
  repoId,
  path,
  onClose,
}: {
  repoId: string;
  path: string;
  onClose: () => void;
}) {
  const t = useTranslations("projectContext");
  const { data, isLoading, error, refetch } = useGetProjectDocContent(repoId, path);
  const gone = error instanceof ApiError && error.status === 404;
  return (
    <Modal width={820} title={<span className="mono">{path}</span>} onClose={onClose}>
      <div style={s.modalBody}>
        {isLoading ? (
          <div aria-busy="true" style={s.loading}>
            <Skeleton height={14} />
            <Skeleton height={14} width="80%" />
          </div>
        ) : error || !data ? (
          <ErrorState
            title={gone ? t("doc.gone") : t("doc.loadError")}
            body={gone ? t("doc.gonePath", { path }) : undefined}
            onRetry={() => refetch()}
          />
        ) : (
          <DocMarkdown>{data.content}</DocMarkdown>
        )}
      </div>
    </Modal>
  );
}
