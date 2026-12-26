"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Badge, Button, EmptyState, ErrorState, Icon, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell/AppShell";
import { useGetMemoryList } from "@/lib/hooks/useGetMemoryList";
import { useRunMemoryCurator } from "@/lib/hooks/useRunMemoryCurator";
import type { MemoryFilters } from "@/lib/queries/memoryQueries";
import { SEARCH_DEBOUNCE_MS } from "./constants";
import { CuratorPanel } from "./CuratorPanel";
import { DetailPane } from "./DetailPane";
import { FilterSidebar } from "./FilterSidebar";
import { formatShortDate, parseFilters, withFilters } from "./helpers";
import { MemoryCard } from "./MemoryCard";
import { s } from "./styles";

/** /memory: browse, search, edit and curate what reviewers learned. Filters and the query live in the URL. */
export function MemoryView() {
  const t = useTranslations("memory");
  const router = useRouter();
  const searchParams = useSearchParams();
  const paramsText = searchParams.toString();
  const filters = parseFilters(searchParams);
  const [draft, setDraft] = useState(filters.q);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { data, isLoading, isError, refetch } = useGetMemoryList(filters);
  const curator = useRunMemoryCurator();

  const navigate = (next: MemoryFilters) =>
    router.replace(`?${withFilters(new URLSearchParams(paramsText), next).toString()}`, { scroll: false });

  // The search box types into local state; the URL (and so the request) follows after a pause.
  useEffect(() => {
    const current = parseFilters(new URLSearchParams(paramsText));
    if (draft === current.q) return;
    const id = setTimeout(() => {
      router.replace(`?${withFilters(new URLSearchParams(paramsText), { ...current, q: draft }).toString()}`, {
        scroll: false,
      });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [draft, paramsText, router]);

  // Every scope (or kind) box unticked means nothing is shown; the request itself stays unfiltered.
  const nothingTicked = filters.noScope || filters.noKind;
  const entries = nothingTicked ? [] : (data?.entries ?? []);
  const selected = entries.find((e) => e.id === selectedId) ?? entries[0];
  const searching = filters.q.trim().length > 0;

  return (
    <AppShell crumb={[{ label: t("page.crumb") }]}>
      <div style={s.layout}>
        <FilterSidebar filters={filters} counts={data?.counts} onChange={navigate} />

        <div style={s.listColumn}>
          <div style={s.listHeader}>
            <div style={s.titleRow}>
              <h1 style={s.h1}>{t("page.heading")}</h1>
              {data && (
                <span style={s.total}>
                  {t("page.count", {
                    count: entries.length,
                    when: formatShortDate(data.last_curated_at) ?? t("page.neverCurated"),
                  })}
                </span>
              )}
              <span style={s.curatorButton}>
                <Button size="sm" icon="Sparkles" loading={curator.isPending} onClick={() => curator.mutate()}>
                  {curator.isPending ? t("curator.running") : t("curator.run")}
                </Button>
              </span>
            </div>
            <div style={s.searchBox}>
              <Icon.Search size={15} style={s.searchIcon} />
              <input
                type="search"
                style={s.searchInput}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={t("page.searchPlaceholder")}
                aria-label={t("page.searchLabel")}
              />
              {searching && data && (
                <Badge color="var(--text-muted)">
                  {data.search_mode === "semantic" ? t("page.searchModeSemantic") : t("page.searchModeKeyword")}
                </Badge>
              )}
            </div>
          </div>

          <div style={s.listBody}>
            {curator.data && (
              <CuratorPanel
                key={curator.data.generated_at}
                report={curator.data}
                onClose={() => curator.reset()}
                onRunAgain={() => curator.mutate()}
              />
            )}
            {isLoading && (
              <div role="status" aria-label={t("page.loading")} style={s.skeletons}>
                <Skeleton height={96} />
                <Skeleton height={96} />
                <Skeleton height={96} />
              </div>
            )}
            {isError && <ErrorState body={t("page.loadError")} onRetry={() => refetch()} />}
            {data && entries.length === 0 && (
              <EmptyState icon="Brain" title={t("page.empty.title")} body={t("page.empty.body")} />
            )}
            {entries.length > 0 && (
              <ul style={s.cards}>
                {entries.map((entry) => (
                  <MemoryCard
                    key={entry.id}
                    entry={entry}
                    active={selected?.id === entry.id}
                    onSelect={setSelectedId}
                  />
                ))}
              </ul>
            )}
          </div>
        </div>

        <DetailPane entry={selected} />
      </div>
    </AppShell>
  );
}
