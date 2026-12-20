"use client";

import { useTranslations } from "next-intl";
import type { MemoryList } from "@devdigest/shared";
import { Checkbox } from "@devdigest/ui";
import type { MemoryFilters } from "@/lib/queries/memoryQueries";
import { ALL_KINDS, ALL_SCOPES } from "./constants";
import { effectiveSelection, toggleValue } from "./helpers";
import { s } from "./styles";

type FilterSidebarProps = {
  filters: MemoryFilters;
  /** Counts of the list on screen, taken before the scope and kind filters; undefined while loading. */
  counts: MemoryList["counts"] | undefined;
  onChange: (next: MemoryFilters) => void;
};

/** Scope and Kind checkboxes with live counts, and the Freshness switches (stale, archived). */
export function FilterSidebar({ filters, counts, onChange }: FilterSidebarProps) {
  const t = useTranslations("memory");
  const scopes = effectiveSelection(filters.scope, ALL_SCOPES, filters.noScope);
  const kinds = effectiveSelection(filters.kind, ALL_KINDS, filters.noKind);

  return (
    <aside style={s.sidebar} aria-label={t("page.filterBadge")}>
      <fieldset style={s.group}>
        <legend style={s.groupLabel}>{t("page.filters.scope")}</legend>
        <div style={s.groupRows}>
          {ALL_SCOPES.map((value) => (
            <Checkbox
              key={value}
              checked={scopes.includes(value)}
              onChange={(on) => {
                const next = toggleValue(filters.scope, ALL_SCOPES, value, on, filters.noScope);
                onChange({ ...filters, scope: next.values, noScope: next.none });
              }}
              label={<RowLabel name={t(`scope.${value}`)} count={counts?.scope[value]} />}
            />
          ))}
        </div>
      </fieldset>

      <fieldset style={s.group}>
        <legend style={s.groupLabel}>{t("page.filters.kind")}</legend>
        <div style={s.groupRows}>
          {ALL_KINDS.map((value) => (
            <Checkbox
              key={value}
              checked={kinds.includes(value)}
              onChange={(on) => {
                const next = toggleValue(filters.kind, ALL_KINDS, value, on, filters.noKind);
                onChange({ ...filters, kind: next.values, noKind: next.none });
              }}
              label={<RowLabel name={t(`kind.${value}`)} count={counts?.kind[value]} />}
            />
          ))}
        </div>
      </fieldset>

      <fieldset style={s.group}>
        <legend style={s.groupLabel}>{t("page.filters.freshness")}</legend>
        <div style={s.groupRows}>
          <Checkbox
            checked={filters.includeStale}
            onChange={(on) => onChange({ ...filters, includeStale: on })}
            label={<RowLabel name={t("page.filters.showStale")} />}
          />
          <Checkbox
            checked={filters.includeArchived}
            onChange={(on) => onChange({ ...filters, includeArchived: on })}
            label={<RowLabel name={t("page.filters.showArchived")} />}
          />
        </div>
      </fieldset>
    </aside>
  );
}

function RowLabel({ name, count }: { name: string; count?: number }) {
  return (
    <span style={s.checkRow}>
      <span style={s.checkName}>{name}</span>
      {count !== undefined && (
        <span className="tnum" style={s.count}>
          {count}
        </span>
      )}
    </span>
  );
}
