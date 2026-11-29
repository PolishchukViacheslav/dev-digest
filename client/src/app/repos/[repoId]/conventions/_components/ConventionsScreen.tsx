/* Client entry for /repos/:repoId/conventions: the app shell with its breadcrumb around the view. */
"use client";

import { useTranslations } from "next-intl";
import { AppShell } from "@/components/app-shell/AppShell";
import { ConventionsView } from "./ConventionsView/ConventionsView";

export function ConventionsScreen({ repoId }: { repoId: string }) {
  const t = useTranslations("conventions");
  return (
    <AppShell crumb={[{ label: t("page.crumbLab") }, { label: t("page.crumbConventions") }]}>
      <ConventionsView repoId={repoId} />
    </AppShell>
  );
}
