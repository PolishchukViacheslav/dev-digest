import { useQuery } from "@tanstack/react-query";
import { multiAgentQueries } from "../queries/multiAgentQueries";

/** Mean duration and cost of each agent's last finished runs (`GET /agent-estimates`). */
export const useGetAgentEstimates = () => useQuery(multiAgentQueries.estimates());
