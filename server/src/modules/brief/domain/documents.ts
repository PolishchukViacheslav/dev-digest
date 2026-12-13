/** Deterministic byte-order compare (never `localeCompare`: its result depends on the locale). */
export function byteCompare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export interface AgentDocumentPaths {
  agentId: string;
  agentName: string;
  /** Already in the agent's own resolved order (direct, then enabled skills). */
  paths: string[];
}

/**
 * Agents in byte-order name order (ties by id); paths deduplicated, first occurrence wins.
 */
export function selectDocuments(agents: readonly AgentDocumentPaths[]): string[] {
  const ordered = [...agents].sort(
    (a, b) => byteCompare(a.agentName, b.agentName) || byteCompare(a.agentId, b.agentId),
  );
  const seen = new Set<string>();
  const out: string[] = [];
  for (const agent of ordered) {
    for (const path of agent.paths) {
      if (seen.has(path)) continue;
      seen.add(path);
      out.push(path);
    }
  }
  return out;
}
