/* Shared empty state for repo-scoped pages whose :repoId matches no known repo
   (stale link / no repo selected). Replaces the misleading "Repo not found"
   ErrorState with a friendly prompt to add or pick a repo. */
"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { EmptyState } from "@devdigest/ui";
import { routes } from "@/lib/routes";

/** Renders the "no repo selected" empty state; its action is a link to onboarding. */
export function RepoNotFound() {
  const t = useTranslations("common");
  return (
    <EmptyState
      icon="GitBranch"
      title={t("repoNotFound.title")}
      body={t("repoNotFound.body")}
      cta={t("repoNotFound.cta")}
      href={routes.onboarding()}
      linkAs={Link}
    />
  );
}
