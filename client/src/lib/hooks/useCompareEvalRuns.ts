import { useQuery } from "@tanstack/react-query";
import { evalQueries } from "../queries/evalQueries";

/** Two finished runs of one agent side by side (base → head). */
export const useCompareEvalRuns = (agentId: string, base: string, head: string) =>
  useQuery(evalQueries.compare(agentId, base, head));
