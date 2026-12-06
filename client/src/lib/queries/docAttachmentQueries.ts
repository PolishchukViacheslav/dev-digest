import { queryOptions } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { DocAttachments, InheritedDoc } from "@devdigest/shared";

/** Repository documents attached to agents and skills, and what an agent inherits through its skills. */
export const docAttachmentQueries = {
  all: () => ["doc-attachments"] as const,
  agents: () => [...docAttachmentQueries.all(), "agent"] as const,
  agent: (agentId: string) =>
    queryOptions({
      queryKey: [...docAttachmentQueries.agents(), agentId] as const,
      queryFn: () => api.get<DocAttachments>(`/agents/${agentId}/context-docs`),
    }),
  skills: () => [...docAttachmentQueries.all(), "skill"] as const,
  skill: (skillId: string) =>
    queryOptions({
      queryKey: [...docAttachmentQueries.skills(), skillId] as const,
      queryFn: () => api.get<DocAttachments>(`/skills/${skillId}/context-docs`),
    }),
  inherited: () => [...docAttachmentQueries.all(), "inherited"] as const,
  agentInherited: (agentId: string) =>
    queryOptions({
      queryKey: [...docAttachmentQueries.inherited(), agentId] as const,
      queryFn: () => api.get<InheritedDoc[]>(`/agents/${agentId}/context-docs/inherited`),
    }),
};
