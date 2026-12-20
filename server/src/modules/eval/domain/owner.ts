/** Owners of a case set (agent or skill) and the skill-run config rule (A16). Pure. */

export type OwnerLike = { kind: 'agent'; id: string } | { kind: 'skill'; id: string };

/** A bare string is an agent id (the agent-owned set). */
export function toOwner(ref: OwnerLike | string): OwnerLike {
  return typeof ref === 'string' ? { kind: 'agent', id: ref } : ref;
}

/**
 * Config of a skill run: the executing agent's prompt, model, provider and strategy with ONLY the skill under test
 * attached (also when it is disabled or not linked to that agent), so another skill's edit never moves its metrics.
 */
export function skillRunConfig<S, C extends { skills: S[] }>(agentConfig: C, skill: S): C {
  return { ...agentConfig, skills: [skill] };
}

/** Default executing agent of a skill run: the agent of the skill's latest run if it still exists, else the first enabled agent by name. */
export function defaultSkillAgent(
  latestRunAgentId: string | null,
  agents: { id: string; name: string; enabled: boolean }[],
): string | null {
  if (latestRunAgentId && agents.some((a) => a.id === latestRunAgentId)) return latestRunAgentId;
  const enabled = agents.filter((a) => a.enabled).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return enabled[0]?.id ?? null;
}
