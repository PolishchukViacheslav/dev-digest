/* FeaturePlaceholder — placeholder screen for routes owned by feature agents: an EmptyState inside the
   page column, with the route's breadcrumb. It renders inside the (app) layout's shell. Feature agents
   (A1–A6) replace it with their real screen. Unused today (future milestones), not dead code. */
"use client";

import { useTranslations } from "next-intl";
import { type Crumb, EmptyState, type IconName } from "@devdigest/ui";
import { usePageCrumb } from "@/components/AppShell/pageCrumbContext";
import { PageContainer } from "./PageContainer";

export function FeaturePlaceholder({
  crumb = [],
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
  usePageCrumb(crumb);
  return (
    <PageContainer>
      <EmptyState icon={icon} title={title} body={body ?? t("featurePlaceholder.defaultBody", { owner })} />
    </PageContainer>
  );
}
