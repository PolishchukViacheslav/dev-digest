import { useQuery } from "@tanstack/react-query";
import { docAttachmentQueries } from "../queries/docAttachmentQueries";

/** The repository documents attached to an agent, in attach order. */
export const useGetAgentDocAttachments = (agentId: string) => useQuery(docAttachmentQueries.agent(agentId));
