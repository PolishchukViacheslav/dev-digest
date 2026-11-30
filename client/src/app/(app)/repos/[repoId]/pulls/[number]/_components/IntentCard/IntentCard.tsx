"use client";

import { useFormatter, useTranslations } from "next-intl";
import { Badge, Button, Card, EmptyState, Icon, SectionLabel, Skeleton } from "@devdigest/ui";
import { useDerivePrIntent } from "@/lib/hooks/useDerivePrIntent";
import { useGetPrIntent } from "@/lib/hooks/useGetPrIntent";
import { useToast } from "@/lib/toast";
import { IntentSources } from "./IntentSources";
import { shortSha } from "../../helpers";
import { isLowContext } from "./helpers";
import { CONFIDENCE_TONE, TONE_COLOR } from "./constants";
import { s } from "./styles";

interface IntentCardProps {
  prId: string;
  onDerived: () => void;
}

export function IntentCard({ prId, onDerived }: IntentCardProps) {
  const t = useTranslations("intent");
  const format = useFormatter();
  const toast = useToast();
  const { data, dataUpdatedAt, isLoading, isError, refetch } = useGetPrIntent(prId);
  const derive = useDerivePrIntent();

  const run = () =>
    derive.mutate(
      { prId },
      {
        onSuccess: onDerived,
        onError: (e) => toast.error(t("deriveError", { message: e.message })),
      },
    );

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

  const record = data.record;

  if (record === null) {
    return (
      <Card pad>
        <EmptyState
          icon="Target"
          title={t("empty.title")}
          body={t("empty.body")}
          cta={t("run")}
          onCta={run}
          ctaLoading={derive.isPending}
        />
        {derive.isPending && <div style={s.deriving}>{t("deriving")}</div>}
      </Card>
    );
  }

  const confidenceTone = TONE_COLOR[CONFIDENCE_TONE[record.confidence]];
  const model = record.provider ? `${record.provider}/${record.model ?? ""}` : (record.model ?? "—");

  return (
    <Card pad>
      <SectionLabel
        icon="Target"
        right={
          <Button
            kind="ghost"
            size="sm"
            icon="RefreshCw"
            loading={derive.isPending}
            aria-label={t("recalculateAria")}
            onClick={run}
          >
            {t("recalculate")}
          </Button>
        }
      >
        {t("title")}
      </SectionLabel>
      <div style={s.body}>
        <div style={s.summaryRow}>
          <blockquote style={s.summary} aria-label={t("summary")}>
            {record.intent}
          </blockquote>
          <Badge color={confidenceTone.color} bg={confidenceTone.bg}>
            {t("confidence.label")}: {t(`confidence.${record.confidence}`)}
          </Badge>
        </div>

        {isLowContext(record) && (
          <div role="note" style={s.warning}>
            <div style={s.warningTitle}>{t("lowContext.title")}</div>
            <div>{t("lowContext.body")}</div>
            {record.missing_context.length > 0 && (
              <ul>
                {record.missing_context.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div style={s.scopeGrid}>
          <div>
            <h4 style={s.heading}>{t("inScope")}</h4>
            {record.in_scope.length === 0 ? (
              <span style={s.none}>{t("noneStated")}</span>
            ) : (
              <ul style={s.list}>
                {record.in_scope.map((item) => (
                  <li key={item} style={s.listItem}>
                    <Icon.CheckCircle size={14} aria-hidden="true" style={s.inScopeIcon} />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <h4 style={s.heading}>{t("outOfScope")}</h4>
            {record.out_of_scope.length === 0 ? (
              <span style={s.none}>{t("noneStated")}</span>
            ) : (
              <ul style={s.list}>
                {record.out_of_scope.map((item) => (
                  <li key={item} style={s.listItem}>
                    <Icon.XCircle size={14} aria-hidden="true" style={s.outOfScopeIcon} />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <IntentSources sources={record.sources} />

        {data.stale && (
          <div style={s.stale}>
            {t("stale", { from: shortSha(record.head_sha), to: shortSha(data.current_head_sha) })}
          </div>
        )}

        <div style={s.meta}>
          {t("meta", {
            // Counted back from when the intent was fetched, not from next-intl's global `now`
            // (the time the document was rendered), which goes stale as the app stays open.
            when: format.relativeTime(new Date(record.derived_at), dataUpdatedAt),
            model,
            sha: shortSha(record.head_sha),
          })}
        </div>
      </div>
    </Card>
  );
}
