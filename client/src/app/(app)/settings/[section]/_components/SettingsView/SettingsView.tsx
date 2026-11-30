/* Settings — left sub-nav + sections. API Keys (OpenRouter + GitHub PAT, with
   Test connection) and Feature Models. Section is deep-linked at
   /settings/:section; the server page validates it and passes it in. */
"use client";

import type React from "react";
import { useId } from "react";
import Link from "next/link";
import { EmptyState, SETTINGS_ITEM, SETTINGS_SECTIONS } from "@devdigest/ui";
import { useTranslations } from "next-intl";
import { usePageCrumb } from "@/components/AppShell/pageCrumbContext";
import { routes } from "@/lib/routes";
import { SettingsApiKeys } from "./_components/SettingsApiKeys/SettingsApiKeys";
import { SettingsModels } from "./_components/SettingsModels/SettingsModels";
import type { SectionKey } from "./constants";
import { s } from "./styles";

/** The panel of each section that has one; the others show a placeholder (A6 adds them). */
const SECTION_PANELS: Partial<Record<SectionKey, React.ComponentType>> = {
  "api-keys": SettingsApiKeys,
  models: SettingsModels,
};

export function SettingsView({ section }: { section: SectionKey }) {
  const t = useTranslations("settings");
  const current = SETTINGS_SECTIONS.find((sec) => sec.key === section) ?? SETTINGS_SECTIONS[0];
  const Panel = SECTION_PANELS[section];
  const navTitleId = useId();
  usePageCrumb([{ label: t("breadcrumb"), href: SETTINGS_ITEM.href }, { label: current.label }]);

  return (
    <div style={s.layout}>
      <nav aria-labelledby={navTitleId} style={s.nav}>
        <h1 id={navTitleId} style={s.navTitle}>
          {t("title")}
        </h1>
        {SETTINGS_SECTIONS.map((sec) => {
          const on = sec.key === section;
          return (
            <Link
              key={sec.key}
              href={routes.settings(sec.key)}
              aria-current={on ? "page" : undefined}
              style={s.navItem(on)}
            >
              {sec.label}
            </Link>
          );
        })}
      </nav>
      <div style={s.pane}>
        {Panel ? (
          <Panel />
        ) : (
          <EmptyState
            icon="Settings"
            title={current.label}
            body={t("fallbackBody", { label: current.label })}
          />
        )}
      </div>
    </div>
  );
}
