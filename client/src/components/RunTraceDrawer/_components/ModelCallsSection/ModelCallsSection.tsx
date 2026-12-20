/* ModelCallsSection — one row per model call of the run (one per diff chunk): label, tokens in→out,
   cost and duration. Shown only for traces that recorded `calls`. */
"use client";

import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { RunTrace } from "@devdigest/shared";
import { formatCost, formatTokens } from "@/lib/format";
import { s } from "@/components/RunTraceDrawer/styles";
import { TraceSection } from "@/components/RunTraceDrawer/_components/TraceSection/TraceSection";

export function ModelCallsSection({ calls }: { calls: NonNullable<RunTrace["calls"]> }) {
  const t = useTranslations("runs");
  return (
    <TraceSection
      icon="Cpu"
      title={t("trace.calls.title")}
      right={<Badge color="var(--text-muted)">{calls.length}</Badge>}
    >
      {calls.map((call, i) => (
        // Calls have no id and arrive in order: the position is their identity.
        <div key={`${call.label}-${i}`} style={s.callRow}>
          <span className="mono" style={s.callLabel}>
            {call.label}
          </span>
          <span className="tnum" style={s.callMeta}>
            {formatTokens(call.tokens_in, call.tokens_out)}
          </span>
          <span className="tnum" style={s.callMeta}>
            {formatCost(call.cost_usd)}
          </span>
          <span className="tnum" style={s.callMeta}>
            {call.ms} ms
          </span>
        </div>
      ))}
    </TraceSection>
  );
}
