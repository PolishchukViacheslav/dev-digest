/* ProjectDocPicker — attach repository documents (specs, docs, insights) to an agent or a skill.
   The repo select picks which clone the list is read from (default: the most recently synced repo);
   the attached paths themselves are not tied to a repo. Owner tabs pass the saved list and persist
   the whole ordered list from `onChange`; the picker keeps no copy of it. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { useRepos } from "@/lib/hooks";
import { PickerBody } from "./PickerBody";
import { defaultRepoId } from "./helpers";
import { s } from "./styles";
import type { ProjectDocPickerProps } from "./types";

export function ProjectDocPicker(props: ProjectDocPickerProps) {
  const t = useTranslations("projectContext");
  const { data: repos, isLoading, isError, refetch } = useRepos();
  const [chosen, setChosen] = React.useState<string | null>(null);

  if (isLoading) {
    return (
      <div style={s.loading}>
        <Skeleton height={40} />
        <Skeleton height={40} />
      </div>
    );
  }
  if (isError || !repos) {
    return <ErrorState title={t("picker.reposLoadError")} onRetry={() => refetch()} />;
  }
  if (repos.length === 0) {
    return <EmptyState icon="FileText" title={t("picker.noRepos.title")} body={t("picker.noRepos.body")} />;
  }

  const repoId = repos.some((r) => r.id === chosen) ? chosen : defaultRepoId(repos);
  if (!repoId) return null;
  return <PickerBody key={repoId} {...props} repoId={repoId} repos={repos} onRepoChange={setChosen} />;
}
