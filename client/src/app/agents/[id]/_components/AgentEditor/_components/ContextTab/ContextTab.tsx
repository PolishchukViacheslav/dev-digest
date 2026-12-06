/* ContextTab — which repository documents this agent receives, and in what order. Every change
   saves at once (the whole ordered list per request, optimistic); a rejected list shows why inline
   and the saved selection stays. Documents inherited through linked skills are listed read-only. */
"use client";

import { useTranslations } from "next-intl";
import { ErrorState, Skeleton } from "@devdigest/ui";
import { ProjectDocPicker } from "@/components/ProjectDocPicker/ProjectDocPicker";
import { toSaveError } from "@/components/ProjectDocPicker/helpers";
import { useGetAgentDocAttachments } from "@/lib/hooks/useGetAgentDocAttachments";
import { useGetAgentInheritedDocs } from "@/lib/hooks/useGetAgentInheritedDocs";
import { useSetAgentDocAttachments } from "@/lib/hooks/useSetAgentDocAttachments";

const LOADING_ROWS = ["a", "b", "c"];

export function ContextTab({ agentId }: { agentId: string }) {
  const t = useTranslations("agents");
  const attachments = useGetAgentDocAttachments(agentId);
  const inherited = useGetAgentInheritedDocs(agentId);
  const setDocs = useSetAgentDocAttachments(agentId);

  if (attachments.isLoading || inherited.isLoading) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 10, maxWidth: 760 }}>
        {LOADING_ROWS.map((k) => (
          <Skeleton key={k} height={40} />
        ))}
      </div>
    );
  }
  if (attachments.isError || inherited.isError || !attachments.data) {
    return (
      <ErrorState
        body={t("context.loadError")}
        onRetry={() => {
          void attachments.refetch();
          void inherited.refetch();
        }}
      />
    );
  }

  return (
    <ProjectDocPicker
      heading={t("context.title")}
      attached={attachments.data.paths}
      inherited={inherited.data}
      footerNote={t("context.untrustedNote")}
      saveError={toSaveError(setDocs.error)}
      onChange={(paths, repoId) => setDocs.mutate({ repoId, paths })}
    />
  );
}
