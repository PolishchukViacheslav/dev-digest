/* HomeView — the root screen. Redirects to the active repo's PR list (the repo picked last, else the
   first one) as soon as the repo list loads; until then, and when there is nothing to redirect to,
   it says why. */
"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ButtonLink, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import type { Repo } from "@devdigest/shared";
import { usePageCrumb } from "@/components/AppShell/pageCrumbContext";
import { PageContainer } from "@/components/PageContainer/PageContainer";
import { useGetRepos } from "@/lib/hooks/useGetRepos";
import { useActiveRepo } from "@/lib/repoContext";
import { routes } from "@/lib/routes";
import { s } from "./styles";

export function HomeView() {
  const t = useTranslations("common");
  const router = useRouter();
  const { activeRepo } = useActiveRepo();
  const repos = useGetRepos();
  // The active repo follows the last pick (the sidebar switcher, stored in localStorage); a stale
  // or missing pick falls back to the first repo.
  const target = activeRepo ?? repos.data?.[0] ?? null;
  usePageCrumb([{ label: t("home.crumb") }]);

  React.useEffect(() => {
    if (target) router.replace(routes.pulls(target.id));
  }, [target, router]);

  return (
    <PageContainer title={t("home.title")} subtitle={t("home.subtitle")}>
      <HomeBody repos={repos} target={target} />
    </PageContainer>
  );
}

function HomeBody({ repos, target }: { repos: ReturnType<typeof useGetRepos>; target: Repo | null }) {
  const t = useTranslations("common");
  if (repos.isLoading) {
    return (
      <div style={s.loading}>
        <Skeleton height={20} width={240} />
        <Skeleton height={48} />
        <Skeleton height={48} />
      </div>
    );
  }
  // The API is down or failed: say so, instead of inviting the user to add a repo.
  if (repos.isError) {
    return (
      <ErrorState
        title={t("home.loadErrorTitle")}
        body={repos.error.message}
        onRetry={() => repos.refetch()}
      />
    );
  }
  if (!target) {
    return (
      <EmptyState
        icon="GitBranch"
        title={t("home.emptyTitle")}
        body={t("home.emptyBody")}
        cta={t("home.emptyCta")}
        href={routes.onboarding()}
        linkAs={Link}
      />
    );
  }
  return (
    <div>
      <p style={s.redirecting}>{t("home.redirecting")}</p>
      <ButtonLink as={Link} href={routes.pulls(target.id)} kind="primary">
        {t("home.open", { name: target.full_name })}
      </ButtonLink>
    </div>
  );
}
