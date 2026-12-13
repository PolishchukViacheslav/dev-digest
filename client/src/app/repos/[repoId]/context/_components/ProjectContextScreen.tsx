/* Client entry for /repos/:repoId/context: the app shell with its breadcrumb around the view. */
"use client";

import { useTranslations } from "next-intl";
import { AppShell } from "@/components/app-shell/AppShell";
import { ProjectContextView } from "./ProjectContextView/ProjectContextView";

export function ProjectContextScreen({ repoId }: { repoId: string }) {
  const t = useTranslations("projectContext");
  return (
    <AppShell crumb={[{ label: t("page.crumbWorkspace") }, { label: t("page.crumbContext") }]}>
      <ProjectContextView repoId={repoId} />
    </AppShell>
  );
}
