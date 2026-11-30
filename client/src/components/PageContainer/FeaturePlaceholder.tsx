/* FeaturePlaceholder — placeholder for routes owned by feature agents: the full app shell with an
   EmptyState. Feature agents (A1–A6) replace it with their real screen. Unused today (future
   milestones), not dead code. */
"use client";

import { useTranslations } from "next-intl";
import { type Crumb, EmptyState, type IconName } from "@devdigest/ui";
import { AppShell } from "@/components/AppShell/AppShell";
import { PageContainer } from "./PageContainer";

export function FeaturePlaceholder({
  crumb,
  title,
  icon = "Boxes",
  owner,
  body,
}: {
  crumb?: Crumb[];
  title: string;
  icon?: IconName;
  owner: string;
  body?: string;
}) {
  const t = useTranslations("shell");
  return (
    <AppShell crumb={crumb}>
      <PageContainer>
        <EmptyState icon={icon} title={title} body={body ?? t("featurePlaceholder.defaultBody", { owner })} />
      </PageContainer>
    </AppShell>
  );
}
