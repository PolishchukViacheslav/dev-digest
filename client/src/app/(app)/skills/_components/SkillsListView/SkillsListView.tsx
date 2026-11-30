/* /skills — the workspace's skills as cards, with search and Add Skill (create or
   import). A card opens the Skill Editor at /skills/:id. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { EmptyState, ErrorState, Icon, Skeleton } from "@devdigest/ui";
import { usePageCrumb } from "@/components/AppShell/pageCrumbContext";
import { useGetSkills } from "@/lib/hooks/useGetSkills";
import { routes } from "@/lib/routes";
import { filterSkills } from "../../helpers";
import { AddSkillMenu } from "../AddSkillMenu";
import { DEFAULT_SKILL_TAB } from "../../constants";
import { SkillCard } from "../SkillCard/SkillCard";
import { s } from "./styles";

const SKELETON_CARDS = ["a", "b", "c"];

export function SkillsListView() {
  const t = useTranslations("skills");
  const { data: skills, isLoading, isError, refetch } = useGetSkills();
  const [search, setSearch] = React.useState("");
  const list = filterSkills(skills ?? [], search);
  usePageCrumb([{ label: t("page.crumbLab") }, { label: t("page.crumbSkills") }]);

  return (
    <div style={s.page}>
        <div style={s.header}>
          <div style={s.headerText}>
            <h1 style={s.h1}>{t("page.heading")}</h1>
            <p style={s.subtitle}>{t("page.subtitle")}</p>
          </div>
          <div className="dd-field" style={s.search}>
            <Icon.Search aria-hidden="true" size={13} style={s.searchIcon} />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("page.searchPlaceholder")}
              aria-label={t("page.searchLabel")}
              style={s.searchInput}
            />
          </div>
          <AddSkillMenu />
        </div>

        {isLoading && (
          <div style={s.grid}>
            {SKELETON_CARDS.map((k) => (
              <Skeleton key={k} height={120} />
            ))}
          </div>
        )}
        {isError && <ErrorState body={t("page.loadError")} onRetry={() => refetch()} />}
        {skills?.length === 0 && (
          <EmptyState icon="Sparkles" title={t("page.empty.title")} body={t("page.empty.body")} />
        )}
        {!!skills?.length && list.length === 0 && (
          <p style={s.noMatch}>{t("page.noMatch", { q: search.trim() })}</p>
        )}
        {list.length > 0 && (
          <ul style={s.grid}>
            {list.map((sk) => (
              <li key={sk.id}>
                <SkillCard skill={sk} href={routes.skill(sk.id, { tab: DEFAULT_SKILL_TAB })} />
              </li>
            ))}
          </ul>
        )}
    </div>
  );
}
