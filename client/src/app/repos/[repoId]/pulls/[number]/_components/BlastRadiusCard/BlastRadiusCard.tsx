"use client";

import { useTranslations } from "next-intl";
import { Badge, Button, Card, MonoLink, SectionLabel, Skeleton } from "@devdigest/ui";
import type { BlastDownstreamEntry } from "@devdigest/shared";
import { useGetBlastRadius } from "@/lib/hooks/useGetBlastRadius";
import { callerHref, symbolsWithoutCallers } from "./helpers";
import { DEGRADED_TONE, s } from "./styles";

interface BlastRadiusCardProps {
  prId: string;
  /** Repo the PR belongs to (used by the resync action). */
  repoId: string;
  /** "owner/name"; null until the repo is loaded (links then render as plain text). */
  repoFullName: string | null;
}

export function BlastRadiusCard({ prId, repoFullName }: BlastRadiusCardProps) {
  const t = useTranslations("blast");
  const { data, isLoading, isError, refetch } = useGetBlastRadius(prId);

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
  const stats = [
    { key: "symbols", value: data.counts.symbols },
    { key: "callers", value: data.counts.callers },
    { key: "endpoints", value: data.counts.endpoints },
    { key: "crons", value: data.counts.crons },
  ] as const;

  return (
    <Card pad>
      <SectionLabel
        icon="GitBranch"
        right={
          data.degraded && data.reason ? (
            <Badge color={DEGRADED_TONE.color} bg={DEGRADED_TONE.bg}>
              {t("degraded.badge", { reason: t(`reason.${data.reason}`) })}
            </Badge>
          ) : undefined
        }
      >
        {t("title")}
      </SectionLabel>
      <div style={s.body}>
        <dl style={s.stats}>
          {stats.map((stat) => (
            <div key={stat.key} style={s.stat}>
              <dd style={s.statValue}>{stat.value}</dd>
              <dt style={s.statLabel}>{t(`stat.${stat.key}`)}</dt>
            </div>
          ))}
        </dl>

        {data.counts.symbols === 0 ? (
          <p style={s.muted}>{t("noSymbols")}</p>
        ) : data.downstream.length === 0 ? (
          <p style={s.muted}>{t("noDownstream", { count: data.counts.symbols })}</p>
        ) : (
          <>
            <ul style={s.list}>
              {data.downstream.map((entry) => (
                <SymbolRow key={entry.symbol} entry={entry} repoFullName={repoFullName} sha={data.indexed_sha} />
              ))}
            </ul>
            {uncalled.length > 0 && <p style={s.muted}>{t("noCallers", { symbols: uncalled.join(", ") })}</p>}
          </>
        )}
      </div>
    </Card>
  );
}

function SymbolRow({
  entry,
  repoFullName,
  sha,
}: {
  entry: BlastDownstreamEntry;
  repoFullName: string | null;
  sha: string | null;
}) {
  const t = useTranslations("blast");
  return (
    <li style={s.row}>
      <div style={s.rowHeader}>
        <span className="mono" style={s.symbol}>
          {entry.symbol}
        </span>
        <span className="mono" style={s.declFile}>
          {entry.file}
        </span>
        <span style={s.count}>{t("callerCount", { count: entry.callers.length })}</span>
      </div>
      <ul style={s.callers}>
        {entry.callers.map((caller) => {
          const href = callerHref(repoFullName, sha, caller);
          const location = `${caller.file}:${caller.line}`;
          return (
            <li key={`${caller.file}:${caller.line}:${caller.name}`} style={s.caller}>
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
        <div style={s.chips}>
          <span style={s.chipsLabel}>{t("endpoints")}</span>
          {entry.endpoints_affected.map((endpoint) => (
            <Badge key={endpoint} mono>
              {endpoint}
            </Badge>
          ))}
        </div>
      )}
    </li>
  );
}
