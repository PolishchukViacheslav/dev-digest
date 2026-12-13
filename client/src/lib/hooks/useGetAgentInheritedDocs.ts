import { useQuery } from "@tanstack/react-query";
import { docAttachmentQueries } from "../queries/docAttachmentQueries";

/** The documents an agent receives through its linked skills (read-only). */
export const useGetAgentInheritedDocs = (agentId: string) =>
  useQuery(docAttachmentQueries.agentInherited(agentId));
