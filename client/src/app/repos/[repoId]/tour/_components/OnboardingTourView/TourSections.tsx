"use client";

import { useTranslations } from "next-intl";
import type { OnboardingSection, OnboardingTour } from "@devdigest/shared";
import { ArchitectureSection } from "./ArchitectureSection";
import { CriticalPathsSection } from "./CriticalPathsSection";
import { FirstTasksSection } from "./FirstTasksSection";
import { OnThisPage } from "./OnThisPage";
import { ReadingPathSection } from "./ReadingPathSection";
import { RunLocallySection } from "./RunLocallySection";
import { s } from "./styles";

interface TourSectionsProps {
  tour: OnboardingTour;
  /** `owner/repo`, for the GitHub links; without it the file rows show no link. */
  fullName: string | null;
}

/** The "On this page" nav and the five sections in the fixed order, each found by its kind. */
export function TourSections({ tour, fullName }: TourSectionsProps) {
  const t = useTranslations("onboarding");
  const by = (kind: OnboardingSection["kind"]) => tour.sections.find((sec) => sec.kind === kind);
  const sha = tour.indexed_sha;
  return (
    <div style={s.layout}>
      <OnThisPage />
      <ol style={s.sections} aria-label={t("sections")}>
        <li>
          <ArchitectureSection section={by("architecture")} />
        </li>
        <li>
          <CriticalPathsSection section={by("critical_paths")} fullName={fullName} sha={sha} />
        </li>
        <li>
          <RunLocallySection section={by("run_locally")} />
        </li>
        <li>
          <ReadingPathSection section={by("reading_path")} />
        </li>
        <li>
          <FirstTasksSection
            section={by("first_tasks")}
            fullName={fullName}
            sha={sha}
            skeletonReason={tour.skeleton_reason}
          />
        </li>
      </ol>
    </div>
  );
}
