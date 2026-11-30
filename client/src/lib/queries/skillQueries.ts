/* skillQueries — query keys + fetchers for skills (/skills) and the skills linked to an
   agent (/agents/:id/skills). Agent links live under the "skills" root so a skill change
   that cascades to them (delete) is reached by prefix invalidation. No 'use client':
   a server prefetch can import this too. */
import { queryOptions } from "@tanstack/react-query";
import type { AgentSkillLink, Skill, SkillStats, SkillVersion } from "@devdigest/shared";
import { api, apiPath } from "../api";

/** Stats aggregate findings over 30 days; they don't need refetching on every visit. */
const STATS_STALE_MS = 60_000;

export const skillQueries = {
  all: () => ["skills"] as const,

  lists: () => [...skillQueries.all(), "list"] as const,
  list: () =>
    queryOptions({
      queryKey: skillQueries.lists(),
      queryFn: () => api.get<Skill[]>("/skills"),
    }),

  details: () => [...skillQueries.all(), "detail"] as const,
  detail: (skillId: string) =>
    queryOptions({
      queryKey: [...skillQueries.details(), skillId] as const,
      queryFn: () => api.get<Skill>(apiPath`/skills/${skillId}`),
    }),

  versionLists: () => [...skillQueries.all(), "versions"] as const,
  /** Version history, newest first. */
  versions: (skillId: string) =>
    queryOptions({
      queryKey: [...skillQueries.versionLists(), skillId] as const,
      queryFn: () => api.get<SkillVersion[]>(apiPath`/skills/${skillId}/versions`),
    }),

  statsAll: () => [...skillQueries.all(), "stats"] as const,
  stats: (skillId: string) =>
    queryOptions({
      queryKey: [...skillQueries.statsAll(), skillId] as const,
      queryFn: () => api.get<SkillStats>(apiPath`/skills/${skillId}/stats`),
      staleTime: STATS_STALE_MS,
    }),

  agentLinkLists: () => [...skillQueries.all(), "agent-links"] as const,
  /** Skills linked to one agent, in prompt order. */
  agentLinks: (agentId: string) =>
    queryOptions({
      queryKey: [...skillQueries.agentLinkLists(), agentId] as const,
      queryFn: () => api.get<AgentSkillLink[]>(apiPath`/agents/${agentId}/skills`),
    }),
};
