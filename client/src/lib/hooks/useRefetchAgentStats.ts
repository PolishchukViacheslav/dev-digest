import { useQueryClient } from "@tanstack/react-query";
import React from "react";
import { agentStatsQueries } from "../queries/agentStatsQueries";

/** A function that refetches the stats queries on screen (GET only): the top-bar Refresh and Retry. */
export function useRefetchAgentStats(): () => Promise<void> {
  const queryClient = useQueryClient();
  return React.useCallback(
    () => queryClient.refetchQueries({ queryKey: agentStatsQueries.all(), type: "active" }),
    [queryClient],
  );
}
