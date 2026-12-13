"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Card, Icon, MonoLink, SectionLabel, Skeleton } from "@devdigest/ui";
import type { BlastDownstreamEntry } from "@devdigest/shared";
import { useGetBlastRadius } from "@/lib/hooks/useGetBlastRadius";
import { useResyncRepoIntel } from "@/lib/hooks/repo-intel";
import { useToast } from "@/lib/toast";
import { BlastGraph } from "./BlastGraph";
import { PriorPrs } from "./PriorPrs";
import { ViewToggle } from "./ViewToggle";
import { DEFAULT_OPEN_ROWS, type BlastView } from "./constants";
import { callableSymbolKeys, callerHref, symbolKey, symbolsWithoutCallers } from "./helpers";
import { CRON_TONE, DEGRADED_TONE, ENDPOINT_TONE, g, s } from "./styles";

interface BlastRadiusCardProps {
  prId: string;
  /** Repo the PR belongs to (used by the resync action). */
  repoId: string;
  /** "owner/name"; null until the repo is loaded (links then render as plain text). */
  repoFullName: string | null;
}

export function BlastRadiusCard({ prId, repoId, repoFullName }: BlastRadiusCardProps) {
  const t = useTranslations("blast");
  const toast = useToast();
  const { data, isLoading, isError, refetch } = useGetBlastRadius(prId);
  const resync = useResyncRepoIntel(repoId);
  // Rows the user toggled; every other row follows the default (first DEFAULT_OPEN_ROWS open).
  const [override, setOverride] = useState<Record<string, boolean>>({});
  const [view, setView] = useState<BlastView>("tree");

  if (isLoading) {
    return (
      <Card pad>
        <div style={s.skeletons}>
          <Skeleton height={14} width="40%" />
          <Skeleton height={14} />
          <Skeleton height={14} width="80%" />
        </div>
      </Card>
    );
  }

  if (isError || !data) {
    return (
      <Card pad>
        <div role="alert" style={s.error}>
          <span>{t("loadError")}</span>
          <Button size="sm" onClick={() => refetch()}>
            {t("retry")}
          </Button>
        </div>
      </Card>
    );
  }

  const uncalled = symbolsWithoutCallers(data);
  const callable = callableSymbolKeys(data);
  const stats = [
    { key: "symbols", icon: Icon.Code, value: data.counts.symbols },
    { key: "callers", icon: Icon.CornerDownRight, value: data.counts.callers },
    { key: "endpoints", icon: Icon.Globe, value: data.counts.endpoints },
    { key: "crons", icon: Icon.Clock, value: data.counts.crons },
  ] as const;

  return (
    <Card pad>
      <SectionLabel
        icon="GitBranch"
        right={
          data.degraded && data.reason ? (
            <div style={s.degraded}>
              <Badge color={DEGRADED_TONE.color} bg={DEGRADED_TONE.bg}>
                {t("degraded.badge", { reason: t(`reason.${data.reason}`) })}
              </Badge>
              <Button
                size="sm"
                loading={resync.isPending}
                disabled={resync.isPending}
                onClick={() =>
                  resync.mutate(undefined, {
                    onError: (e) => toast.error(t("resync.error", { message: e.message })),
                  })
                }
              >
                {t("resync.button")}
              </Button>
              <span aria-live="polite" style={s.resyncNote}>
                {resync.isSuccess ? t("resync.started") : ""}
              </span>
            </div>
          ) : undefined
        }
      >
        {t("title")}
      </SectionLabel>
      <div style={s.body}>
        <div style={g.statsRow}>
          <dl style={s.stats}>
            {stats.map((stat) => (
              <div key={stat.key} style={s.stat}>
                <stat.icon aria-hidden="true" size={15} style={s.statIcon} />
                <dd style={s.statValue}>{stat.value}</dd>
                <dt style={s.statLabel}>{t(`stat.${stat.key}`)}</dt>
              </div>
            ))}
          </dl>
          <ViewToggle value={view} onChange={setView} />
        </div>

        {data.counts.symbols === 0 ? (
          <p style={s.muted}>{t("noSymbols")}</p>
        ) : data.downstream.length === 0 ? (
          <p style={s.muted}>{t("noDownstream", { count: data.counts.symbols })}</p>
        ) : view === "graph" ? (
          <BlastGraph data={data} />
        ) : (
          <>
            <ul style={s.list}>
              {data.downstream.map((entry, index) => (
                <SymbolRow
                  key={entry.symbol}
                  entry={entry}
                  callable={callable.has(symbolKey(entry))}
                  repoFullName={repoFullName}
                  sha={data.indexed_sha}
                  open={override[entry.symbol] ?? index < DEFAULT_OPEN_ROWS}
                  onToggle={(next) => setOverride((o) => ({ ...o, [entry.symbol]: next }))}
                />
              ))}
            </ul>
            {uncalled.length > 0 && <p style={s.muted}>{t("noCallers", { symbols: uncalled.join(", ") })}</p>}
          </>
        )}
        <hr style={g.divider} />
        <PriorPrs prId={prId} />
      </div>
    </Card>
  );
}

function SymbolRow({
  entry,
  callable,
  repoFullName,
  sha,
  open,
  onToggle,
}: {
  entry: BlastDownstreamEntry;
  /** Function-like symbols render as `name()`. */
  callable: boolean;
  repoFullName: string | null;
  sha: string | null;
  open: boolean;
  onToggle: (next: boolean) => void;
}) {
  const t = useTranslations("blast");
  const bodyId = useId();
  return (
    <li style={s.row}>
      <button
        type="button"
        style={s.toggle}
        aria-expanded={open}
        aria-controls={bodyId}
        aria-label={t("rowToggle", { symbol: entry.symbol })}
        onClick={() => onToggle(!open)}
      >
        <Icon.ChevronDown aria-hidden="true" size={14} style={s.chevron(open)} />
        <Icon.Code aria-hidden="true" size={14} style={s.symbolIcon} />
        <span className="mono" style={s.symbol}>
          {entry.symbol}
          {callable ? "()" : ""}
        </span>
        <span className="mono" style={s.declFile}>
          {entry.file}
        </span>
        <span style={s.count}>{t("callerCount", { count: entry.callers.length })}</span>
        {entry.endpoints_affected.length > 0 && (
          <span style={s.countPlain}>{t("endpointCount", { count: entry.endpoints_affected.length })}</span>
        )}
      </button>
      {open && (
        <div id={bodyId} style={s.rowBody}>
          <ul style={s.callers}>
            {entry.callers.map((caller) => {
              const href = callerHref(repoFullName, sha, caller);
              const location = `${caller.file}:${caller.line}`;
              return (
                <li key={`${caller.file}:${caller.line}:${caller.name}`} style={s.caller}>
                  <Icon.CornerDownRight aria-hidden="true" size={14} style={s.callerMarker} />
                  {href ? (
                    <MonoLink href={href}>{location}</MonoLink>
                  ) : (
                    <span className="mono" style={s.plainLocation}>
                      {location}
                    </span>
                  )}
                  <span className="mono" style={s.callerName}>
                    {caller.name}
                  </span>
                </li>
              );
            })}
          </ul>
          {entry.endpoints_affected.length > 0 && (
            <div role="group" aria-label={t("endpoints")} style={s.chips}>
              {entry.endpoints_affected.map((endpoint) => (
                <Badge key={endpoint} mono icon="Globe" color={ENDPOINT_TONE.color} bg={ENDPOINT_TONE.bg}>
                  {endpoint}
                </Badge>
              ))}
            </div>
          )}
          {entry.crons_affected.length > 0 && (
            <div role="group" aria-label={t("crons")} style={s.chips}>
              {entry.crons_affected.map((cron) => (
                <Badge key={cron} mono icon="Clock" color={CRON_TONE.color} bg={CRON_TONE.bg}>
                  {cron}
                </Badge>
              ))}
            </div>
          )}
        </div>
      )}
    </li>
  );
}
