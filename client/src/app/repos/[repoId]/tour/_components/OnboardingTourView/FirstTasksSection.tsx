"use client";

import { useTranslations } from "next-intl";
import type { OnboardingSection, OnboardingSkeletonReason } from "@devdigest/shared";
import { FileOpenLink } from "./FileOpenLink";
import { SectionCard } from "./SectionCard";
import { s } from "./styles";

interface FirstTasksSectionProps {
  section: OnboardingSection | undefined;
  fullName: string | null;
  sha: string | null;
  /** Why the tour was generated without the model, when it was; named in the empty note. */
  skeletonReason: OnboardingSkeletonReason | null;
}

export function FirstTasksSection({ section, fullName, sha, skeletonReason }: FirstTasksSectionProps) {
  const t = useTranslations("onboarding");
  const tasks = section?.tasks ?? [];
  return (
    <SectionCard kind="first_tasks">
      {tasks.length === 0 ? (
        <p style={s.note}>
          {skeletonReason
            ? t("empty.first_tasks_reason", { reason: t(`reason.${skeletonReason}.short`) })
            : t("empty.first_tasks")}
        </p>
      ) : (
        <ul style={s.rows}>
          {tasks.map((task) => (
            <li key={task.title} style={{ ...s.rowText, flex: "none" }}>
              <span style={s.taskTitle}>{task.title}</span>
              {task.detail && <span style={s.why}>{task.detail}</span>}
              <ul style={s.rows}>
                {task.files.map((file) => (
                  <li key={file} style={s.path}>
                    {fullName && sha ? <FileOpenLink fullName={fullName} sha={sha} path={file} /> : file}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}
