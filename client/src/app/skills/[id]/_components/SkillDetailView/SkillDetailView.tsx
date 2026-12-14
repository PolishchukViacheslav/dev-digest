/* /skills/:id — Skill Editor: the skill list on the left, the open skill's header and
   tabbed editor (Config / Preview / Evals / Versions / Stats / Context) on the right, with
   "Run on evals" in its header. */
"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Badge, ErrorState, Icon, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell/AppShell";
import { NotFoundState } from "@/components/NotFoundState/NotFoundState";
import { SkillTypeBadge } from "@/components/SkillTypeBadge/SkillTypeBadge";
import { ApiError } from "@/lib/api";
import { useGetSkill } from "@/lib/hooks/useGetSkill";
import { useGetSkills } from "@/lib/hooks/useGetSkills";
import { AddSkillMenu } from "../../../_components/AddSkillMenu";
import { SkillCard } from "../../../_components/SkillCard/SkillCard";
import type { SkillTab } from "../../constants";
import { toSkillTab } from "../../helpers";
import { SkillEditor } from "../SkillEditor/SkillEditor";
import { RunSkillEvalsButton } from "./RunSkillEvalsButton";
import { s } from "./styles";

export function SkillDetailView({ skillId }: { skillId: string }) {
  const t = useTranslations("skills");
  const router = useRouter();
  const search = useSearchParams();
  const { data: skills } = useGetSkills();
  const { data: skill, isLoading, isError, error, refetch } = useGetSkill(skillId);

  const tab = toSkillTab(search.get("tab"));
  // The agent picked in the Evals tab, kept here so the header "Run on evals" runs with the same one.
  // Tied to the skill: opening another skill starts from its default again.
  const [evalPick, setEvalPick] = useState<{ skillId: string; agentId: string } | null>(null);
  const evalAgentId = evalPick?.skillId === skillId ? evalPick.agentId : null;
  const pickEvalAgent = (agentId: string) => setEvalPick({ skillId, agentId });
  const setTab = (next: SkillTab) => {
    const sp = new URLSearchParams(search.toString());
    sp.set("tab", next);
    router.replace(`/skills/${skillId}?${sp.toString()}`);
  };

  const crumb = [
    { label: t("page.crumbLab") },
    { label: t("page.crumbSkills"), href: "/skills" },
    { label: skill?.name ?? t("detail.crumbSkill") },
  ];

  // No skill with this id (a stale link, or it was deleted): retrying won't help.
  if (error instanceof ApiError && error.status === 404) {
    return (
      <AppShell crumb={crumb}>
        <NotFoundState
          title={t("detail.notFound.title")}
          body={t("detail.notFound.body")}
          backHref="/skills"
          backLabel={t("detail.notFound.back")}
        />
      </AppShell>
    );
  }

  if (isError) {
    return (
      <AppShell crumb={crumb}>
        <ErrorState
          fullScreen
          title={t("detail.loadErrorTitle")}
          body={error instanceof ApiError ? error.message : t("detail.loadError")}
          onRetry={() => refetch()}
        />
      </AppShell>
    );
  }

  return (
    <AppShell crumb={crumb}>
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
                  href={`/skills/${sk.id}?tab=${tab}`}
                  active={sk.id === skillId}
                  // Deleting the skill open in the editor leaves its (now 404) page.
                  onDeleted={sk.id === skillId ? () => router.replace("/skills") : undefined}
                />
              </li>
            ))}
          </ul>
        </div>

        {isLoading || !skill ? (
          <div style={s.loading}>
            <Skeleton height={24} width={240} />
            <Skeleton height={200} />
          </div>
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
              <RunSkillEvalsButton skillId={skill.id} pickedAgentId={evalAgentId} onStarted={() => setTab("evals")} />
            </div>
            <div style={s.editorBody}>
              <SkillEditor skill={skill} tab={tab} onTab={setTab} evalAgentId={evalAgentId} onEvalAgent={pickEvalAgent} />
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
