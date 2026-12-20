"use client";

import { useTranslations } from "next-intl";
import {
  Dropdown,
  Icon,
  type DropdownItemDef,
  type DropdownTriggerProps,
  type IconName,
} from "@devdigest/ui";
import type { CiRunsFilter } from "@/lib/queries/ciQueries";
import { RUN_PERIODS, RUN_SOURCES, RUN_STATUSES, type RunPeriod } from "./constants";
import { s } from "./styles";

type CiRunsFiltersProps = {
  filter: CiRunsFilter & { days: RunPeriod };
  agents: readonly { id: string; name: string }[];
  repos: readonly string[];
  onChange: (patch: Partial<CiRunsFilter>) => void;
};

/** The five filter chips of CI Runs (period, agent, repo, status, source). Each opens a menu; a chip
 *  that differs from "all" is highlighted. The view keeps the values in the URL (CI-AC21). */
export function CiRunsFilters({ filter, agents, repos, onChange }: CiRunsFiltersProps) {
  const t = useTranslations("ci");
  const agentName = filter.agent ? (agents.find((a) => a.id === filter.agent)?.name ?? filter.agent) : null;
  const pick = (selected: boolean): IconName | undefined => (selected ? "Check" : undefined);

  return (
    <fieldset style={s.filters}>
      <legend className="dd-sr-only">{t("runs.filters.label")}</legend>
      <FilterChip
        icon="Calendar"
        label={t("runs.filters.period", { days: filter.days })}
        active={false}
        items={RUN_PERIODS.map((days) => ({
          label: t("runs.filters.period", { days }),
          icon: pick(filter.days === days),
          onClick: () => onChange({ days }),
        }))}
      />
      <FilterChip
        icon="Cpu"
        label={agentName ?? t("runs.filters.allAgents")}
        active={!!filter.agent}
        items={[
          {
            label: t("runs.filters.allAgents"),
            icon: pick(!filter.agent),
            onClick: () => onChange({ agent: undefined }),
          },
          ...agents.map((a) => ({
            label: a.name,
            icon: pick(filter.agent === a.id),
            onClick: () => onChange({ agent: a.id }),
          })),
        ]}
      />
      <FilterChip
        icon="GitBranch"
        label={filter.repo ?? t("runs.filters.allRepos")}
        active={!!filter.repo}
        items={[
          {
            label: t("runs.filters.allRepos"),
            icon: pick(!filter.repo),
            onClick: () => onChange({ repo: undefined }),
          },
          ...repos.map((repo) => ({
            label: repo,
            icon: pick(filter.repo === repo),
            onClick: () => onChange({ repo }),
          })),
        ]}
      />
      <FilterChip
        label={filter.status ? t(`common.runStatus.${filter.status}`) : t("runs.filters.allStatuses")}
        active={!!filter.status}
        items={[
          {
            label: t("runs.filters.allStatuses"),
            icon: pick(!filter.status),
            onClick: () => onChange({ status: undefined }),
          },
          ...RUN_STATUSES.map((status) => ({
            label: t(`common.runStatus.${status}`),
            icon: pick(filter.status === status),
            onClick: () => onChange({ status }),
          })),
        ]}
      />
      <FilterChip
        icon="Workflow"
        label={filter.source ? t(`common.targets.${filter.source}`) : t("runs.filters.allSources")}
        active={!!filter.source}
        items={[
          {
            label: t("runs.filters.allSources"),
            icon: pick(!filter.source),
            onClick: () => onChange({ source: undefined }),
          },
          ...RUN_SOURCES.map((source) => ({
            label: t(`common.targets.${source}`),
            icon: pick(filter.source === source),
            onClick: () => onChange({ source }),
          })),
        ]}
      />
    </fieldset>
  );
}

function FilterChip({
  icon,
  label,
  active,
  items,
}: {
  icon?: IconName;
  label: string;
  active: boolean;
  items: DropdownItemDef[];
}) {
  return (
    <Dropdown
      width={240}
      items={items}
      trigger={(props) => <ChipButton {...props} icon={icon} label={label} active={active} />}
    />
  );
}

function ChipButton({
  icon,
  label,
  active,
  ...trigger
}: DropdownTriggerProps & { icon?: IconName; label: string; active: boolean }) {
  const I = icon ? Icon[icon] : null;
  return (
    <button type="button" {...trigger} style={active ? { ...s.chip, ...s.chipActive } : s.chip}>
      {I && <I aria-hidden="true" size={13} />}
      {label}
      <Icon.ChevronDown aria-hidden="true" size={12} />
    </button>
  );
}
