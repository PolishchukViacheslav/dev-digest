import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { intentQueries } from "../queries/intentQueries";
import { reviewQueries } from "../queries/reviewQueries";
import { runQueries } from "../queries/runQueries";

/**
 * A stable callback that refreshes everything a finished run changes on a PR: its run lists
 * (active + history), its reviews and findings, and its intent (reviews derive it server-side).
 */
export function useInvalidatePrActivity(prId: string | null) {
  const client = useQueryClient();
  return useCallback(() => {
    if (!prId) return;
    void Promise.all([
      client.invalidateQueries({ queryKey: runQueries.byPrAll(prId) }),
      client.invalidateQueries({ queryKey: reviewQueries.byPr(prId).queryKey }),
      client.invalidateQueries({ queryKey: intentQueries.detail(prId).queryKey }),
    ]);
  }, [client, prId]);
}
