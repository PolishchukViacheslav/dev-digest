/* SkillsTab — which workspace skills this agent uses, and in what order. Ticking a skill
   links it (appended to the prompt), unticking unlinks it; linked skills reorder by drag
   or, from the handle, with the arrow keys. Every change saves at once (the whole ordered
   set per request, optimistic). Only linked skills that are enabled reach the prompt. */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Badge, Checkbox, ErrorState, Icon, Skeleton } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { SkillTypeBadge } from "@/components/SkillTypeBadge";
import { useGetAgentSkillLinks } from "@/lib/hooks/useGetAgentSkillLinks";
import { useGetSkills } from "@/lib/hooks/useGetSkills";
import { useSetAgentSkills } from "@/lib/hooks/useSetAgentSkills";
import { routes } from "@/lib/routes";
import { filterByName, moveItem, orderedSkillIds } from "./helpers";
import { s } from "./styles";

const LOADING_ROWS = ["a", "b", "c"];

export function SkillsTab({ agentId }: { agentId: string }) {
  const t = useTranslations("agents");
  const skillsQuery = useGetSkills();
  const linksQuery = useGetAgentSkillLinks(agentId);
  const setSkills = useSetAgentSkills(agentId);
  const [filter, setFilter] = React.useState("");
  const [dragId, setDragId] = React.useState<string | null>(null);
  const [overId, setOverId] = React.useState<string | null>(null);
  const listRef = React.useRef<HTMLOListElement>(null);
  const hintId = React.useId();
  // A handle moved with the keyboard: focus it again once it is rendered at its new place
  // (React may move the focused row's DOM node, which drops focus).
  const refocus = React.useRef<{ id: string; index: number } | null>(null);

  const skills = skillsQuery.data ?? [];
  const byId = new Map(skills.map((sk) => [sk.id, sk]));
  const linkedIds = orderedSkillIds(linksQuery.data ?? []).filter((id) => byId.has(id));
  const linked = linkedIds.map((id) => byId.get(id)).filter((sk): sk is Skill => sk !== undefined);
  const linkedSet = new Set(linkedIds);
  const enabledCount = linked.filter((sk) => sk.enabled).length;
  const available = filterByName(
    skills.filter((sk) => !linkedSet.has(sk.id)),
    filter,
  );

  React.useEffect(() => {
    const target = refocus.current;
    if (!target || linkedIds.indexOf(target.id) !== target.index) return;
    refocus.current = null;
    const handle = listRef.current?.querySelector<HTMLElement>(`[data-handle-id="${target.id}"]`);
    if (handle && document.activeElement !== handle) handle.focus();
  });

  if (skillsQuery.isLoading || linksQuery.isLoading) {
    return (
      <div style={s.loading}>
        {LOADING_ROWS.map((k) => (
          <Skeleton key={k} height={40} />
        ))}
      </div>
    );
  }
  if (skillsQuery.isError || linksQuery.isError) {
    return (
      <ErrorState
        body={t("skills.loadError")}
        onRetry={() => {
          void skillsQuery.refetch();
          void linksQuery.refetch();
        }}
      />
    );
  }

  const save = (skillIds: string[]) => setSkills.mutate({ skillIds });
  const link = (skillId: string) => save([...linkedIds, skillId]);
  const unlink = (skillId: string) => save(linkedIds.filter((id) => id !== skillId));
  const move = (skillId: string, to: number) => {
    const from = linkedIds.indexOf(skillId);
    if (from < 0 || to < 0 || to >= linkedIds.length || from === to) return;
    save(moveItem(linkedIds, from, to));
  };

  const onHandleKeyDown = (e: React.KeyboardEvent, skillId: string, index: number) => {
    const delta = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
    if (!delta) return;
    e.preventDefault();
    const to = index + delta;
    if (to < 0 || to >= linkedIds.length) return;
    refocus.current = { id: skillId, index: to };
    move(skillId, to);
  };

  const endDrag = () => {
    setDragId(null);
    setOverId(null);
  };

  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <h2 style={s.h2}>{t("skills.title")}</h2>
        <span style={s.counter} aria-live="polite">
          {t("skills.enabledCount", { linked: enabledCount, total: linkedIds.length })}
        </span>
        <Link href={routes.skills()} style={s.manageLink}>
          {t("skills.manageSkills")}
        </Link>
      </div>
      <p style={s.hint}>{t("skills.orderHint")}</p>

      {skills.length === 0 ? (
        <p style={s.muted}>{t("skills.noSkills")}</p>
      ) : (
        <>
          <h3 style={s.sectionTitle}>{t("skills.linkedHeading")}</h3>
          <p id={hintId} className="dd-sr-only">
            {t("skills.reorderHint")}
          </p>
          {linked.length === 0 ? (
            <p style={s.muted}>{t("skills.noneLinked")}</p>
          ) : (
            <ol ref={listRef} style={s.list}>
              {linked.map((sk, index) => (
                <li
                  key={sk.id}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", sk.id);
                    setDragId(sk.id);
                  }}
                  onDragOver={(e) => {
                    if (!dragId) return;
                    e.preventDefault();
                    if (overId !== sk.id) setOverId(sk.id);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragId) move(dragId, index);
                    endDrag();
                  }}
                  onDragEnd={endDrag}
                  style={s.row({
                    linked: true,
                    dropTarget: overId === sk.id && dragId !== sk.id,
                    dragging: dragId === sk.id,
                  })}
                >
                  <button
                    type="button"
                    data-handle-id={sk.id}
                    aria-label={t("skills.reorderLabel", { name: sk.name })}
                    aria-describedby={hintId}
                    title={t("skills.reorderHint")}
                    onKeyDown={(e) => onHandleKeyDown(e, sk.id, index)}
                    style={s.handle}
                  >
                    <Icon.Menu aria-hidden="true" size={14} />
                  </button>
                  <SkillCheck skill={sk} checked onChange={() => unlink(sk.id)} />
                  <SkillMeta skill={sk} />
                  <span className="mono" style={s.position}>
                    {t("skills.position", { position: index + 1 })}
                  </span>
                </li>
              ))}
            </ol>
          )}

          <h3 style={s.sectionTitle}>{t("skills.availableHeading")}</h3>
          <div className="dd-field" style={s.filter}>
            <Icon.Search aria-hidden="true" size={13} style={s.filterIcon} />
            <input
              type="search"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder={t("skills.filterPlaceholder")}
              aria-label={t("skills.filterLabel")}
              style={s.filterInput}
            />
          </div>
          {available.length === 0 ? (
            filter.trim() && <p style={s.muted}>{t("skills.noMatch", { q: filter.trim() })}</p>
          ) : (
            <ul style={s.list}>
              {available.map((sk) => (
                <li key={sk.id} style={s.row({ linked: false, dropTarget: false, dragging: false })}>
                  <span style={s.handleSpacer} />
                  <SkillCheck skill={sk} checked={false} onChange={() => link(sk.id)} />
                  <SkillMeta skill={sk} />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

/** The link checkbox, labelled with the skill name. */
function SkillCheck({ skill, checked, onChange }: { skill: Skill; checked: boolean; onChange: () => void }) {
  return (
    <div style={s.check}>
      <Checkbox checked={checked} onChange={onChange} label={<span style={s.name}>{skill.name}</span>} />
    </div>
  );
}

/** Type badge, plus a "disabled" badge for a skill that is switched off in Skills. */
function SkillMeta({ skill }: { skill: Skill }) {
  const t = useTranslations("agents");
  return (
    <>
      <SkillTypeBadge type={skill.type} />
      {!skill.enabled && (
        <span title={t("skills.disabledTitle")}>
          <Badge color="var(--text-muted)">{t("skills.disabled")}</Badge>
        </span>
      )}
    </>
  );
}
