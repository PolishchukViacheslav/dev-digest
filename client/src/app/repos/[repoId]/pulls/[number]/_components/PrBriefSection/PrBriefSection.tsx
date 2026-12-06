"use client";

import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { Button, Card, EmptyState, SectionLabel, Skeleton } from "@devdigest/ui";
import type { PrBriefRecord } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import { useGeneratePrBrief } from "@/lib/hooks/useGeneratePrBrief";
import { useGetPrBrief } from "@/lib/hooks/useGetPrBrief";
import { useIsGeneratingPrBrief } from "@/lib/hooks/useIsGeneratingPrBrief";
import { BlastRadiusCard } from "../BlastRadiusCard/BlastRadiusCard";
import { IntentCard } from "../IntentCard/IntentCard";
import { LatestReviewBanner } from "./LatestReviewBanner";
import { shortSha, unusedInputs } from "./briefState";
import { s } from "./styles";

interface PrBriefSectionProps {
  prId: string;
  repoId: string;
  repoFullName: string | null;
  onPrRefresh: () => void;
}

export function PrBriefSection({ prId, repoId, repoFullName, onPrRefresh }: PrBriefSectionProps) {
  const t = useTranslations("brief");
  const format = useFormatter();
  const { data, isLoading, isError, refetch } = useGetPrBrief(prId);
  const generate = useGeneratePrBrief();
  const generating = useIsGeneratingPrBrief(prId);

  const run = () => generate.mutate(prId, { onSuccess: onPrRefresh });

  if (isLoading) {
    return (
      <Card pad>
        <div style={s.skeletons} aria-busy="true">
          <Skeleton height={14} width="30%" />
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

  const record = data.record;
  const error = generate.error;

  return (
    <section style={s.section} aria-busy={generating} aria-label={t("title")}>
      <div style={s.header}>
        <SectionLabel
          icon="FileText"
          right={
            record && (
              <Button
                kind="ghost"
                size="sm"
                icon="RefreshCw"
                loading={generating}
                aria-label={t("refreshAria")}
                onClick={run}
              >
                {t("refresh")}
              </Button>
            )
          }
        >
          {t("title")}
        </SectionLabel>

        {generating ? (
          <div style={s.skeletons} role="presentation">
            <Skeleton height={14} />
            <Skeleton height={14} width="70%" />
          </div>
        ) : (
          record && <p style={s.summary}>{record.summary}</p>
        )}

        {data.stale && record && (
          <div style={s.stale}>
            {t("stale", { from: shortSha(record.head_sha), to: shortSha(data.current_head_sha) })}
          </div>
        )}

        {error && (
          <div role="alert" style={s.error}>
            <span>{t("generateError", { message: error.message })}</span>
            <Button size="sm" onClick={run} disabled={generating}>
              {t("retry")}
            </Button>
            {error instanceof ApiError && error.code === "config_error" && (
              <Link href="/settings/models" style={s.errorLink}>
                {t("configErrorLink")}
              </Link>
            )}
          </div>
        )}

        {record && !generating && (
          <div style={s.meta}>
            {t("meta", {
              model: record.model,
              when: format.relativeTime(new Date(record.generated_at)),
            })}
          </div>
        )}
      </div>

      <LatestReviewBanner prId={prId} />

      {record === null && (
        <Card pad>
          <EmptyState
            icon="FileText"
            title={t("empty.title")}
            body={t("empty.body")}
            cta={t("generate")}
            onCta={run}
            ctaLoading={generating}
          />
        </Card>
      )}

      <div style={s.grid}>
        <div style={s.column}>
          {record && record.intent === null ? (
            <MissingBlock title={t("block.intent")} message={t("missing.intent")} />
          ) : (
            <IntentCard prId={prId} onDerived={onPrRefresh} />
          )}
          {record && (
            <div>
              <h4 style={s.blockTitle}>{t("block.risks")}</h4>
              {/* Replaced by the risk-areas list when it lands. */}
              <span style={s.missing}>{t("count.risks", { count: record.risks.risks.length })}</span>
            </div>
          )}
        </div>
        <div style={s.column}>
          {record && record.blast === null ? (
            <MissingBlock title={t("block.blast")} message={t("missing.blast")} />
          ) : (
            <BlastRadiusCard prId={prId} repoId={repoId} repoFullName={repoFullName} />
          )}
        </div>
      </div>

      {record && (
        <div>
          {/* Replaced by the review-focus list when it lands. */}
          <span style={s.missing}>{t("count.focus", { count: record.review_focus.length })}</span>
        </div>
      )}

      {record && <DataNote inputs={record.inputs} />}
    </section>
  );
}

function MissingBlock({ title, message }: { title: string; message: string }) {
  return (
    <Card pad>
      <h4 style={s.blockTitle}>{title}</h4>
      <span style={s.missing}>{message}</span>
    </Card>
  );
}

function DataNote({ inputs }: { inputs: PrBriefRecord["inputs"] }) {
  const t = useTranslations("brief");
  const unused = unusedInputs(inputs);
  if (unused.length === 0) return null;
  return (
    <div role="note" style={s.note}>
      <div>{t("note.title")}</div>
      <ul style={s.noteList}>
        {unused.map((input) => {
          const kind = t(`input.kind.${input.kind}`);
          const status = t(`input.status.${input.status}`);
          return (
            <li key={input.kind}>
              {input.detail
                ? t("note.itemDetail", { kind, status, detail: input.detail })
                : t("note.item", { kind, status })}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
