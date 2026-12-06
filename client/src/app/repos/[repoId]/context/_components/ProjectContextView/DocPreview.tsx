"use client";

import { useTranslations } from "next-intl";
import { ErrorState, Skeleton } from "@devdigest/ui";
import type { ProjectDoc } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import { useGetProjectDocContent } from "@/lib/hooks/useGetProjectDocContent";
import { DocMarkdown } from "@/components/DocMarkdown/DocMarkdown";
import { s } from "./styles";

/** The read-only preview pane for one selected document. `doc` is undefined when `?doc=` names a path the list does not hold. */
export function DocPreview({
  repoId,
  path,
  doc,
  listLoading,
}: {
  repoId: string;
  path: string;
  doc: ProjectDoc | undefined;
  listLoading: boolean;
}) {
  const t = useTranslations("projectContext");
  const unavailable = doc && doc.status !== "ok";
  return (
    <section aria-label={t("doc.previewLabel", { path })} style={s.previewPane}>
      <header style={s.previewHeader}>
        <h2 style={{ ...s.previewPath, margin: 0, fontWeight: 600 }}>{path}</h2>
        {doc && <span style={s.usedBy}>{t("doc.usedBy", { count: doc.used_by })}</span>}
      </header>
      {listLoading ? (
        <BodySkeleton />
      ) : unavailable ? (
        <p style={s.centered}>
          {doc.status === "too_large" ? t("doc.tooLargeBody") : t("doc.unreadableBody")}
        </p>
      ) : (
        <DocBody repoId={repoId} path={path} />
      )}
    </section>
  );
}

function DocBody({ repoId, path }: { repoId: string; path: string }) {
  const t = useTranslations("projectContext");
  const { data, isLoading, error, refetch } = useGetProjectDocContent(repoId, path);

  if (isLoading) return <BodySkeleton />;
  if (error || !data) {
    const gone = error instanceof ApiError && error.status === 404;
    return (
      <ErrorState
        title={gone ? t("doc.gone") : t("doc.loadError")}
        body={gone ? t("doc.gonePath", { path }) : undefined}
        onRetry={() => refetch()}
      />
    );
  }
  return (
    <div style={s.previewBody}>
      <DocMarkdown>{data.content}</DocMarkdown>
    </div>
  );
}

function BodySkeleton() {
  return (
    <div style={{ ...s.previewBody, display: "flex", flexDirection: "column", gap: 12 }} aria-busy="true">
      <Skeleton height={26} width="40%" />
      <Skeleton height={14} />
      <Skeleton height={14} width="90%" />
      <Skeleton height={14} width="75%" />
    </div>
  );
}
