/* repoContext.ts — the active-repo context and its hooks. The provider component is RepoProvider.tsx.
   No 'use client' (hooks and a context, no component); only client modules import it, because
   createContext throws in a Server Component. */
import React from "react";
import type { Repo } from "@devdigest/shared";

export interface ActiveRepo {
  repoId: string | null;
  setRepoId: (id: string) => void;
  repos: Repo[];
  activeRepo: Repo | null;
  reposLoaded: boolean;
}

export const RepoContext = React.createContext<ActiveRepo>({
  repoId: null,
  setRepoId: () => {},
  repos: [],
  activeRepo: null,
  reposLoaded: false,
});

export function useActiveRepo(): ActiveRepo {
  return React.useContext(RepoContext);
}

/**
 * True once the repos list has loaded and the given :repoId matches none of
 * them — i.e. a stale/invalid repo in the URL ("no repo selected"). Repo-scoped
 * pages use this to show a friendly empty state instead of a "Repo not found"
 * error. Returns false while repos are still loading (avoids a flash) and on a
 * repos fetch failure (let the page surface its real error in that case).
 */
export function useRepoNotFound(repoId: string | null | undefined): boolean {
  const { repos, reposLoaded } = useActiveRepo();
  return reposLoaded && repoId != null && !repos.some((r) => r.id === repoId);
}
