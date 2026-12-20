/* GroundingSection — the grounding gate's result ("{kept}/{total} passed") and every finding it
   dropped with the reason. Shown only for traces that recorded `grounding_dropped`. */
"use client";

import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { RunTrace } from "@devdigest/shared";
import { parseGrounding } from "@/components/RunTraceDrawer/helpers";
import { s } from "@/components/RunTraceDrawer/styles";
import { TraceSection } from "@/components/RunTraceDrawer/_components/TraceSection/TraceSection";

export function GroundingSection({
  grounding,
  dropped,
}: {
  /** `stats.grounding`, e.g. "2/3 passed". */
  grounding: string;
  dropped: NonNullable<RunTrace["grounding_dropped"]>;
}) {
  const t = useTranslations("runs");
  const parsed = parseGrounding(grounding);
  return (
    <TraceSection
      icon="Shield"
      title={t("trace.grounding.title")}
      right={
        <Badge color={dropped.length > 0 ? "var(--warn)" : "var(--ok)"}>
          {t("trace.grounding.droppedCount", { count: dropped.length })}
        </Badge>
      }
    >
      <div style={s.groundingLine}>
        {parsed ? t("trace.grounding.passed", { kept: parsed.kept, total: parsed.total }) : grounding}
      </div>
      {dropped.length === 0 ? (
        <span style={s.noToolCalls}>{t("trace.grounding.none")}</span>
      ) : (
        <>
          <div style={s.sectionHint}>{t("trace.grounding.dropped")}</div>
          {dropped.map((d, i) => (
            <div key={`${d.file}:${d.start_line}-${i}`} style={s.droppedRow}>
              <span style={s.droppedTitle}>{d.title}</span>
              <span className="mono" style={s.droppedMeta}>
                {t("trace.grounding.lines", { file: d.file, start: d.start_line, end: d.end_line })}
              </span>
              <span style={s.droppedReason}>{d.reason}</span>
            </div>
          ))}
        </>
      )}
    </TraceSection>
  );
}
