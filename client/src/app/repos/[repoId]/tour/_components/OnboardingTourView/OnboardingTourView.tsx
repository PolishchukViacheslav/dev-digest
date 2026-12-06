"use client";

import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { Button, Card, EmptyState, Skeleton } from "@devdigest/ui";
import type { OnboardingSkeletonReason, OnboardingTour } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import { useSettings } from "@/lib/hooks/core";
import { useActiveRepo } from "@/lib/repo-context";
import { useResyncRepoIntel } from "@/lib/hooks/repo-intel";
import { useGenerateOnboardingTour } from "@/lib/hooks/useGenerateOnboardingTour";
import { useGetOnboardingTour } from "@/lib/hooks/useGetOnboardingTour";
import { useIsGeneratingOnboardingTour } from "@/lib/hooks/useIsGeneratingOnboardingTour";
import { TourSections } from "./TourSections";
import { isIndexReason, isRetryReason, onboardingProvider, shortSha } from "./helpers";
import { s } from "./styles";

interface OnboardingTourViewProps {
  repoId: string;
  /** Short repo name (without the owner) shown in the title. */
  repoName: string;
}

export function OnboardingTourView({ repoId, repoName }: OnboardingTourViewProps) {
  const t = useTranslations("onboarding");
  const format = useFormatter();
  const { data, isLoading, isError, refetch } = useGetOnboardingTour(repoId);
  const generate = useGenerateOnboardingTour();
  const generating = useIsGeneratingOnboardingTour(repoId);
  const { repos } = useActiveRepo();
  const fullName = repos.find((r) => r.id === repoId)?.full_name ?? null;

  const run = () => generate.mutate(repoId);

  if (isLoading) {
    return (
      <Card pad>
        <div style={s.skeletons} aria-busy="true">
          <Skeleton height={20} width="40%" />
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
          <span>{t("loadError.title")}</span>
          <Button size="sm" onClick={() => refetch()}>
            {t("retry")}
          </Button>
        </div>
      </Card>
    );
  }

  const tour = data.tour;
  const error = generate.error;
  const notReplaced = data.not_replaced_reason;

  return (
    <section style={s.page} aria-busy={generating} aria-label={t("title")}>
      <div style={s.header}>
        <div style={s.titleBlock}>
          <h1 style={s.title}>
            {t("header.title")} <span style={s.repoName}>{repoName}</span>
          </h1>
          {tour && (
            <div style={s.meta}>
              {t("header.meta", {
                count: tour.files_indexed,
                when: format.relativeTime(new Date(tour.generated_at)),
              })}
            </div>
          )}
        </div>
        {tour && (
          <Button
            kind="ghost"
            size="sm"
            icon="RefreshCw"
            loading={generating}
            disabled={generating}
            onClick={run}
          >
            {t("regenerate")}
          </Button>
        )}
      </div>

      {generating && <div style={s.generating}>{t("generate.generating")}</div>}

      {data.stale && tour && (
        <div style={s.stale}>
          {t("stale", { from: shortSha(tour.indexed_sha), to: shortSha(data.current_indexed_sha) })}
        </div>
      )}

      {tour && tour.mode === "skeleton" && tour.skeleton_reason && (
        <SkeletonStatus reason={tour.skeleton_reason} repoId={repoId} generating={generating} onRetry={run} />
      )}

      {notReplaced && (
        <div role="alert" style={s.notice}>
          <span>{t("notice", { reason: t(`reason.${notReplaced}.short`) })}</span>
          <Button size="sm" onClick={run} disabled={generating}>
            {t("retry")}
          </Button>
        </div>
      )}

      {error && (
        <div role="alert" style={s.error}>
          <span>{t("generateError", { message: error.message || t("unknownError") })}</span>
          <Button size="sm" onClick={run} disabled={generating}>
            {t("retry")}
          </Button>
          {error instanceof ApiError && error.code === "config_error" && (
            <Link href="/settings/models" style={s.link}>
              {t("configErrorLink")}
            </Link>
          )}
        </div>
      )}

      {tour === null ? (
        <Card pad>
          <EmptyState
            icon="Boxes"
            title={t("generate.title")}
            body={t("generate.body")}
            cta={t("generate.cta")}
            onCta={run}
            ctaLoading={generating}
          />
        </Card>
      ) : (
        <TourSections tour={tour as OnboardingTour} fullName={fullName} />
      )}
    </section>
  );
}

interface SkeletonStatusProps {
  reason: OnboardingSkeletonReason;
  repoId: string;
  generating: boolean;
  onRetry: () => void;
}

/** The status line of a skeleton tour: the reason and the one action that can fix it. */
function SkeletonStatus({ reason, repoId, generating, onRetry }: SkeletonStatusProps) {
  const t = useTranslations("onboarding");
  const { data: settings } = useSettings();
  const resync = useResyncRepoIntel(repoId);

  return (
    <div style={s.notice}>
      <span>{t(`reason.${reason}.line`, { provider: onboardingProvider(settings) })}</span>
      {isIndexReason(reason) && (
        <Button size="sm" loading={resync.isPending} onClick={() => resync.mutate()}>
          {t("resync")}
        </Button>
      )}
      {isRetryReason(reason) && (
        <Button size="sm" onClick={onRetry} disabled={generating}>
          {t("retry")}
        </Button>
      )}
      {reason === "model_not_configured" && (
        <Link href="/settings/models" style={s.link}>
          {t("configErrorLink")}
        </Link>
      )}
    </div>
  );
}
