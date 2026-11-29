/* Conventions — /repos/:repoId/conventions. Extract house rules from the repo, decide each
   candidate, and turn the accepted ones into a skill. */
"use client";

import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { AppShell } from "@/components/app-shell/AppShell";
import { ConventionsView } from "./_components/ConventionsView/ConventionsView";

export default function ConventionsPage() {
  const t = useTranslations("conventions");
  const { repoId } = useParams<{ repoId: string }>();
  return (
    <AppShell crumb={[{ label: t("page.crumbLab") }, { label: t("page.crumbConventions") }]}>
      <ConventionsView repoId={repoId} />
    </AppShell>
  );
}
