/* RepoProvider.tsx — tracks the active repo for the shell + :repoId routing.
   Priority: repoId in the URL path > localStorage > first repo from the API.
   Context and hooks: repoContext.ts. */
"use client";

import React from "react";
import { usePathname } from "next/navigation";
import type { Repo } from "@devdigest/shared";
import { useGetRepos } from "./hooks/useGetRepos";
import { RepoContext } from "./repoContext";

/** localStorage key for the last repo the user picked. */
const REPO_STORAGE_KEY = "dd-repo";

const NO_REPOS: Repo[] = [];

function repoIdFromPath(pathname: string | null): string | null {
  const id = pathname?.match(/^\/repos\/([^/]+)/)?.[1];
  return id ? decodeURIComponent(id) : null;
}

export function RepoProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { data: repos, isSuccess: reposLoaded } = useGetRepos();
  const [stored, setStored] = React.useState<string | null>(null);

  React.useEffect(() => {
    try {
      setStored(localStorage.getItem(REPO_STORAGE_KEY));
    } catch {
      /* ignore */
    }
  }, []);

  const setRepoId = React.useCallback((id: string) => {
    setStored(id);
    try {
      localStorage.setItem(REPO_STORAGE_KEY, id);
    } catch {
      /* ignore */
    }
  }, []);

  const list = repos ?? NO_REPOS;
  const fromPath = repoIdFromPath(pathname);
  const repoId = fromPath ?? stored ?? list[0]?.id ?? null;
  const activeRepo = list.find((r) => r.id === repoId) ?? null;

  // This provider re-renders on every navigation (usePathname). A new value object each time would
  // re-render every useActiveRepo consumer; this one changes only when the repo state does.
  const value = React.useMemo(
    () => ({ repoId, setRepoId, repos: list, activeRepo, reposLoaded }),
    [repoId, setRepoId, list, activeRepo, reposLoaded],
  );
  return <RepoContext.Provider value={value}>{children}</RepoContext.Provider>;
}
