/* ContextTab — which repository documents this skill carries, and in what order. Every change saves
   at once (the whole ordered list per request, optimistic); a rejected list shows why inline.
   Any agent using the skill inherits these documents. */
"use client";

import { useTranslations } from "next-intl";
import { ErrorState, Skeleton } from "@devdigest/ui";
import { ProjectDocPicker } from "@/components/ProjectDocPicker/ProjectDocPicker";
import { toSaveError } from "@/components/ProjectDocPicker/helpers";
import { useGetSkillDocAttachments } from "@/lib/hooks/useGetSkillDocAttachments";
import { useSetSkillDocAttachments } from "@/lib/hooks/useSetSkillDocAttachments";
import { serializeAttached } from "./helpers";
import { s } from "./styles";

const LOADING_ROWS = ["a", "b", "c"];

export function ContextTab({ skillId }: { skillId: string }) {
  const t = useTranslations("skills");
  const attachments = useGetSkillDocAttachments(skillId);
  const setDocs = useSetSkillDocAttachments(skillId);

  if (attachments.isLoading) {
    return (
      <div style={s.loading}>
        {LOADING_ROWS.map((k) => (
          <Skeleton key={k} height={40} />
        ))}
      </div>
    );
  }
  if (attachments.isError || !attachments.data) {
    return <ErrorState body={t("context.loadError")} onRetry={() => void attachments.refetch()} />;
  }

  const paths = attachments.data.paths;
  return (
    <ProjectDocPicker
      heading={t("context.title", { count: paths.length })}
      attached={paths}
      footerNote={t("context.inheritNote")}
      saveError={toSaveError(setDocs.error)}
      onChange={(next, repoId) => setDocs.mutate({ repoId, paths: next })}
    >
      <figure style={s.box}>
        <figcaption className="dd-sr-only">{t("context.serializesAria")}</figcaption>
        <div style={s.caption} aria-hidden="true">
          {t("context.serializesAs")}
        </div>
        <pre style={s.code}>{serializeAttached(paths)}</pre>
      </figure>
    </ProjectDocPicker>
  );
}
