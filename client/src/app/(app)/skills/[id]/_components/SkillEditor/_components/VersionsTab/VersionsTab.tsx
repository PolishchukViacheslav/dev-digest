/* VersionsTab — the skill's version history (newest first), with a diff per version and
   Restore (which saves the old body as a new version). */
"use client";

import { useTranslations } from "next-intl";
import { ErrorState, Skeleton } from "@devdigest/ui";
import type { SkillVersion } from "@devdigest/shared";
import { useGetSkillVersions } from "@/lib/hooks/useGetSkillVersions";
import { useRestoreSkillVersion } from "@/lib/hooks/useRestoreSkillVersion";
import { useToast } from "@/lib/toast";
import { s } from "./styles";
import { VersionRow } from "./VersionRow";

export function VersionsTab({ skillId, currentVersion }: { skillId: string; currentVersion: number }) {
  const t = useTranslations("skills");
  const toast = useToast();
  const { data: versions, isLoading, isError, refetch } = useGetSkillVersions(skillId);
  const restore = useRestoreSkillVersion();

  if (isLoading) return <Skeleton height={200} />;
  if (isError) return <ErrorState body={t("detail.editor.versions.loadError")} onRetry={() => refetch()} />;
  if (!versions?.length) return <p style={s.muted}>{t("detail.editor.versions.noneYet")}</p>;

  const restoreVersion = (v: SkillVersion) => {
    if (!window.confirm(t("detail.editor.versions.restoreConfirm", { version: v.version }))) return;
    restore.mutate(
      { skillId, version: v.version },
      {
        onSuccess: (skill) =>
          toast.success(
            t("detail.editor.versions.restoredToast", { version: v.version, newVersion: skill.version }),
          ),
      },
    );
  };

  return (
    <div style={s.wrap}>
      <h2 style={s.h2}>{t("detail.editor.versions.title")}</h2>
      <p style={s.subtitle}>
        {t("detail.editor.versions.subtitle", { count: versions.length })} ·{" "}
        {t("detail.editor.versions.reproducibilityNote")}
      </p>
      <ol style={s.list}>
        {versions.map((v, idx) => (
          <VersionRow
            key={v.version}
            version={v}
            previous={versions[idx + 1]}
            isCurrent={v.version === currentVersion}
            restoring={restore.isPending}
            onRestore={() => restoreVersion(v)}
          />
        ))}
      </ol>
    </div>
  );
}
