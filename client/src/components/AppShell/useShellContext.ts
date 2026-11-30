import React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { ShellContext } from "@devdigest/ui";
import { useDeleteRepo } from "@/lib/hooks/useDeleteRepo";
import { useGetPulls } from "@/lib/hooks/useGetPulls";
import { useActiveRepo } from "@/lib/repoContext";
import { routes } from "@/lib/routes";
import { useTheme } from "@/lib/themeContext";
import { activeKeyFor, toShellRepo } from "./helpers";

interface ShellContextOptions {
  onOpenCommandPalette: () => void;
}

/**
 * Assembles the `ShellContext` consumed by AppFrame: active nav key, the repo
 * list/active repo (mapped to the shell shape), theme, PR count, and the repo
 * selection / add / removal actions.
 */
export function useShellContext({ onOpenCommandPalette }: ShellContextOptions): ShellContext {
  const t = useTranslations("shell");
  const pathname = usePathname() ?? "/";
  const router = useRouter();
  const { theme, toggle } = useTheme();
  const { repoId, repos, activeRepo, setRepoId } = useActiveRepo();
  const { data: pulls } = useGetPulls(repoId);
  // `mutate` is stable; the object useMutation returns is new every render, so depending on it would
  // rebuild the shell context (and re-render the whole frame) on every render.
  const { mutate: deleteRepo } = useDeleteRepo();

  const onSelectRepo = React.useCallback(
    (id: string) => {
      setRepoId(id);
      router.push(routes.pulls(id));
    },
    [setRepoId, router],
  );

  const onAddRepo = React.useCallback(() => router.push(routes.onboarding()), [router]);

  const onRemoveRepo = React.useCallback(
    (id: string) => {
      const target = repos.find((r) => r.id === id);
      const ok = window.confirm(
        t("removeRepo.confirm", { name: target?.full_name ?? t("removeRepo.fallbackName") }),
      );
      if (!ok) return;
      deleteRepo(
        { repoId: id },
        {
          onSuccess: () => {
            if (repoId === id) {
              const next = repos.find((r) => r.id !== id);
              router.push(next ? routes.pulls(next.id) : routes.onboarding());
            }
          },
        },
      );
    },
    [repos, repoId, t, deleteRepo, router],
  );

  return React.useMemo<ShellContext>(
    () => ({
      Link,
      activeKey: activeKeyFor(pathname),
      repoId,
      repos: repos.map(toShellRepo),
      activeRepo: activeRepo ? toShellRepo(activeRepo) : null,
      theme,
      onToggleTheme: toggle,
      onOpenCommandPalette,
      onSelectRepo,
      onAddRepo,
      onRemoveRepo,
      // Sidebar badge = PRs that still NEED review, not the total PR count.
      // 0 → undefined so the badge hides entirely when nothing needs review.
      prCount: pulls?.filter((p) => p.status === "needs_review").length || undefined,
    }),
    [
      pathname,
      repoId,
      repos,
      activeRepo,
      theme,
      toggle,
      onOpenCommandPalette,
      onSelectRepo,
      onAddRepo,
      onRemoveRepo,
      pulls,
    ],
  );
}
