"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState } from "@devdigest/ui";
import { usePageCrumb } from "@/components/AppShell/pageCrumbContext";
import { useFormatTimestamp } from "@/lib/hooks/useFormatTimestamp";
import { useGetConventions } from "@/lib/hooks/useGetConventions";
import { useExtractConventions } from "@/lib/hooks/useExtractConventions";
import { useActiveRepo } from "@/lib/repoContext";
import { useToast } from "@/lib/toast";
import { ConventionCard } from "../ConventionCard/ConventionCard";
import { CreateSkillModal } from "../CreateSkillModal/CreateSkillModal";
import { ConventionsSkeleton } from "./ConventionsSkeleton";
import { s } from "./styles";

export function ConventionsView({ repoId }: { repoId: string }) {
  const t = useTranslations("conventions");
  const toast = useToast();
  const formatTimestamp = useFormatTimestamp();
  const { repos } = useActiveRepo();
  const repo = repos?.find((r) => r.id === repoId);
  const { data, isLoading, isError, refetch } = useGetConventions(repoId);
  const extract = useExtractConventions(repoId);
  const [skillOpen, setSkillOpen] = useState(false);
  usePageCrumb([{ label: t("page.crumbLab") }, { label: t("page.crumbConventions") }]);

  const runExtraction = () =>
    extract.mutate(undefined, {
      onSuccess: (list) =>
        toast.success(
          t("page.extracted", { count: list.candidates.filter((c) => c.status === "pending").length }),
        ),
      onError: (e) => toast.error(`${t("page.extractionFailed")}: ${e.message}`),
    });

  const candidates = data?.candidates ?? [];
  const acceptedCount = candidates.filter((c) => c.status === "accepted").length;
  const repoName = repo?.full_name ?? t("page.repoFallback");

  if (isLoading) return <ConventionsSkeleton />;
  if (isError || !data) {
    return <ErrorState title={t("page.loadError")} onRetry={() => refetch()} />;
  }

  return (
    <div style={s.page}>
      <header style={s.header}>
        <div>
          <h1 style={s.title}>
            {t("page.headingPrefix")}
            <span style={s.repoName}>{repoName}</span>
          </h1>
          <p style={s.subtitle}>
            {data.last_scan_at
              ? `${t("page.candidateCount", { count: candidates.length })} · ${t("page.lastScan", {
                  time: formatTimestamp(data.last_scan_at),
                })}`
              : t("page.subtitle")}
          </p>
        </div>
        {data.last_scan_at && (
          <div style={s.actions}>
            <span style={s.counter}>
              {t("page.acceptedCount", { accepted: acceptedCount, total: candidates.length })}
            </span>
            <Button
              icon="RefreshCw"
              loading={extract.isPending}
              disabled={extract.isPending}
              onClick={runExtraction}
            >
              {extract.isPending ? t("page.scanning") : t("page.rescan")}
            </Button>
            <Button
              kind="primary"
              icon="Sparkles"
              disabled={acceptedCount === 0}
              onClick={() => setSkillOpen(true)}
            >
              {t("page.createSkill")}
            </Button>
          </div>
        )}
      </header>

      {extract.isPending && <p style={s.hint}>{t("page.scanningHint")}</p>}
      {extract.isError && (
        <div role="alert" style={s.error}>
          {t("page.extractionFailed")}: {extract.error.message}
        </div>
      )}
      {data.scan && (
        <p style={s.hint}>
          {t("page.scanStats", {
            proposed: data.scan.proposed,
            dropped: data.scan.dropped_no_evidence,
            skipped: data.scan.skipped_duplicates,
          })}
        </p>
      )}

      {!data.last_scan_at ? (
        <EmptyState
          icon="ListChecks"
          title={t("page.empty.title")}
          body={t("page.empty.body")}
          cta={extract.isPending ? t("page.scanning") : t("page.empty.cta")}
          onCta={runExtraction}
          ctaLoading={extract.isPending}
        />
      ) : (
        <ul style={s.list}>
          {candidates.map((c) => (
            <li key={c.id}>
              <ConventionCard
                repoId={repoId}
                candidate={c}
                repoFullName={repo?.full_name}
                branch={repo?.default_branch}
              />
            </li>
          ))}
        </ul>
      )}

      {skillOpen && (
        <CreateSkillModal repoId={repoId} repoName={repoName} onClose={() => setSkillOpen(false)} />
      )}
    </div>
  );
}
