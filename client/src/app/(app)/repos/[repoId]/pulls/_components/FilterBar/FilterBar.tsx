/* FilterBar — search box, status chips, sort select, and refresh for the PR list. */
"use client";

import { useTranslations } from "next-intl";
import { Chip, Button, TextInput, SelectInput } from "@devdigest/ui";
import { PULL_SORTS } from "../../constants";
import { STATUS_FILTERS } from "./constants";
import { s } from "./styles";

export function FilterBar({
  active,
  onActive,
  query,
  onQuery,
  sort,
  onSort,
  onRefresh,
  refreshing,
}: {
  active: string;
  onActive: (k: string) => void;
  query: string;
  onQuery: (v: string) => void;
  sort: string;
  onSort: (v: string) => void;
  onRefresh: () => void;
  refreshing: boolean;
}) {
  const t = useTranslations("prReview");
  const sortOptions = PULL_SORTS.map((value) => ({ value, label: t(`list.sort.${value}`) }));
  return (
    <div style={s.filterBar}>
      <div style={s.filterChips}>
        <div style={s.search}>
          <TextInput
            value={query}
            onChange={onQuery}
            placeholder={t("list.filterPlaceholder")}
            aria-label={t("list.filterLabel")}
          />
        </div>
        {STATUS_FILTERS.map((key) => (
          <Chip key={key} active={active === key} onClick={() => onActive(key)}>
            {t(`list.filter.${key}`)}
          </Chip>
        ))}
      </div>
      <div style={s.filterActions}>
        <SelectInput
          value={sort}
          onChange={onSort}
          options={sortOptions}
          mono={false}
          aria-label={t("list.sortLabel")}
        />
        <Button
          kind="secondary"
          size="sm"
          icon="RefreshCw"
          onClick={onRefresh}
          disabled={refreshing}
        >
          {refreshing ? t("list.refreshing") : t("list.refresh")}
        </Button>
      </div>
    </div>
  );
}
