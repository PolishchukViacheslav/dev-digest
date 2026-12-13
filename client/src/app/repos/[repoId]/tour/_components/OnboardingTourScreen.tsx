/* Client entry for /repos/:repoId/tour: the app shell with its breadcrumb around the view. */
"use client";

import { useTranslations } from "next-intl";
import { AppShell } from "@/components/app-shell/AppShell";
import { useActiveRepo } from "@/lib/repo-context";
import { OnboardingTourView } from "./OnboardingTourView/OnboardingTourView";

export function OnboardingTourScreen({ repoId }: { repoId: string }) {
  const t = useTranslations("onboarding");
  const { repos } = useActiveRepo();
  const fullName = repos.find((r) => r.id === repoId)?.full_name ?? null;
  return (
    <AppShell crumb={[{ label: fullName ?? t("title") }, { label: t("title") }]}>
      <OnboardingTourView repoId={repoId} repoName={fullName?.split("/").pop() ?? repoId} />
    </AppShell>
  );
}
