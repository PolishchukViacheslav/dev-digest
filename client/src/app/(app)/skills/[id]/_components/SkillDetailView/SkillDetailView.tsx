/* /skills/:id — Skill Editor: the skill list on the left, the open skill's header and
   tabbed editor (Config / Preview / Versions / Stats) on the right. The tab lives in ?tab=;
   switching it doesn't call the Next server. */
"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Badge, ErrorState, Icon } from "@devdigest/ui";
import { usePageCrumb } from "@/components/AppShell/pageCrumbContext";
import { NotFoundState } from "@/components/NotFoundState/NotFoundState";
import { SkillTypeBadge } from "@/components/SkillTypeBadge";
import { ApiError } from "@/lib/api";
import { useGetSkill } from "@/lib/hooks/useGetSkill";
import { useGetSkills } from "@/lib/hooks/useGetSkills";
import { useUpdateSearchParams } from "@/lib/hooks/useUpdateSearchParams";
import { routes, SEARCH_PARAM } from "@/lib/routes";
import { AddSkillMenu } from "../../../_components/AddSkillMenu";
import { SkillCard } from "../../../_components/SkillCard/SkillCard";
import type { SkillTab } from "../../../constants";
import { toSkillTab } from "../../helpers";
import { SkillEditor } from "../SkillEditor/SkillEditor";
import { SkillEditorSkeleton } from "./SkillDetailSkeleton";
import { s } from "./styles";

export function SkillDetailView({ skillId }: { skillId: string }) {
  const t = useTranslations("skills");
  const router = useRouter();
  const search = useSearchParams();
  const updateSearch = useUpdateSearchParams();
  const { data: skills } = useGetSkills();
  const { data: skill, isLoading, isError, error, refetch } = useGetSkill(skillId);

  const tab = toSkillTab(search.get(SEARCH_PARAM.tab));
  const setTab = (next: SkillTab) => updateSearch({ [SEARCH_PARAM.tab]: next });

  usePageCrumb([
    { label: t("page.crumbLab") },
    { label: t("page.crumbSkills"), href: routes.skills() },
    { label: skill?.name ?? t("detail.crumbSkill") },
  ]);

  // No skill with this id (a stale link, or it was deleted): retrying won't help.
  if (error instanceof ApiError && error.status === 404) {
    return (
      <NotFoundState
        title={t("detail.notFound.title")}
        body={t("detail.notFound.body")}
        backHref={routes.skills()}
        backLabel={t("detail.notFound.back")}
      />
    );
  }

  if (isError) {
    return (
      <ErrorState
        fullScreen
        title={t("detail.loadErrorTitle")}
        body={error instanceof ApiError ? error.message : t("detail.loadError")}
        onRetry={() => refetch()}
      />
    );
  }

  return (
    <div style={s.layout}>
      <div style={s.sidebar}>
        <div style={s.sidebarHead}>
          <h2 style={s.sidebarTitle}>{t("page.heading")}</h2>
          <AddSkillMenu />
        </div>
        <ul style={s.sidebarList}>
          {(skills ?? []).map((sk) => (
            <li key={sk.id}>
              <SkillCard
                skill={sk}
                href={routes.skill(sk.id, { tab })}
                active={sk.id === skillId}
                // Deleting the skill open in the editor leaves its (now 404) page.
                onDeleted={sk.id === skillId ? () => router.replace(routes.skills()) : undefined}
              />
            </li>
          ))}
        </ul>
      </div>

      {isLoading || !skill ? (
        <SkillEditorSkeleton />
      ) : (
        <div style={s.editorCol}>
          <div style={s.editorHead}>
            <Icon.Sparkles aria-hidden="true" size={18} style={s.headIcon} />
            <h1 style={s.h1}>{skill.name}</h1>
            <SkillTypeBadge type={skill.type} />
            <Badge color="var(--text-muted)" mono>
              {t("detail.version", { version: skill.version })}
            </Badge>
            {!skill.enabled && <Badge color="var(--text-muted)">{t("detail.disabled")}</Badge>}
          </div>
          <div style={s.editorBody}>
            <SkillEditor skill={skill} tab={tab} onTab={setTab} />
          </div>
        </div>
      )}
    </div>
  );
}
