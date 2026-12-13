"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { EmptyState, ErrorState } from "@devdigest/ui";
import { useGetProjectDocs } from "@/lib/hooks/useGetProjectDocs";
import { useActiveRepo } from "@/lib/repo-context";
import { DocList } from "./DocList";
import { DocPreview } from "./DocPreview";
import { s } from "./styles";

const DOC_PARAM = "doc";

export function ProjectContextView({ repoId }: { repoId: string }) {
  const t = useTranslations("projectContext");
  const router = useRouter();
  const searchParams = useSearchParams();
  const { repos, reposLoaded } = useActiveRepo();
  const { data: list, isLoading, isError, refetch } = useGetProjectDocs(repoId);

  const selectedPath = searchParams.get(DOC_PARAM);
  const selectedDoc = list?.docs.find((d) => d.path === selectedPath);

  const select = (path: string) => {
    const next = new URLSearchParams(searchParams.toString());
    next.set(DOC_PARAM, path);
    router.replace(`?${next.toString()}`, { scroll: false });
  };

  if (reposLoaded && repos.length === 0) {
    return <EmptyState icon="FileText" title={t("page.noRepos.title")} body={t("page.noRepos.body")} />;
  }

  return (
    <div style={s.layout}>
      <DocList
        list={list}
        isLoading={isLoading}
        isError={isError}
        selectedPath={selectedPath}
        onSelect={select}
        onRefresh={() => refetch()}
      />
      <div style={s.previewPane}>
        {isError ? (
          <ErrorState title={t("page.loadError")} onRetry={() => refetch()} />
        ) : selectedPath && list?.cloned !== false ? (
          <DocPreview
            key={selectedPath}
            repoId={repoId}
            path={selectedPath}
            doc={selectedDoc}
            listLoading={isLoading}
          />
        ) : (
          <p style={s.centered}>{t("page.selectPrompt")}</p>
        )}
      </div>
    </div>
  );
}
