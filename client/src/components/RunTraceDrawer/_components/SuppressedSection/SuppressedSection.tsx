/* SuppressedSection — findings the run did not store because they match a learned dismissal: severity
   (when the trace recorded it), title, file:line and the memory entry id. Shown only for traces that
   recorded a non-empty `suppressed`. */
"use client";

import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { RunTrace } from "@devdigest/shared";
import { SEVERITY_COLOR } from "@/components/RunTraceDrawer/constants";
import { s } from "@/components/RunTraceDrawer/styles";
import { TraceSection } from "@/components/RunTraceDrawer/_components/TraceSection/TraceSection";

export function SuppressedSection({ suppressed }: { suppressed: NonNullable<RunTrace["suppressed"]> }) {
  const t = useTranslations("runs");
  return (
    <TraceSection
      icon="EyeOff"
      title={t("trace.suppressed.title")}
      right={<Badge color="var(--text-muted)">{suppressed.length}</Badge>}
    >
      <div style={s.sectionHint}>{t("trace.suppressed.hint")}</div>
      {suppressed.map((f, i) => (
        <div key={`${f.memory_id}-${f.file}:${f.start_line}-${i}`} style={s.droppedRow}>
          <span style={s.suppressedHead}>
            {f.severity && (
              <Badge color={SEVERITY_COLOR[f.severity]} bg="transparent">
                {f.severity}
              </Badge>
            )}
            <span style={s.droppedTitle}>{f.title}</span>
          </span>
          <span className="mono" style={s.droppedMeta}>
            {t("trace.suppressed.location", { file: f.file, line: f.start_line })}
          </span>
          <span className="mono" style={s.droppedMeta}>
            {t("trace.suppressed.memory", { id: f.memory_id })}
          </span>
        </div>
      ))}
    </TraceSection>
  );
}
