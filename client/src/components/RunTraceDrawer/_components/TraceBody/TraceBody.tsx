/* TraceBody — the Trace tab content: Configuration, Stats, Findings, Prompt
   assembly, Tool calls, and Raw output sections for one persisted RunTrace. */
"use client";

import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { RunTrace, FindingRecord } from "@devdigest/shared";
import { PROMPT_COLORS } from "@/components/RunTraceDrawer/constants";
import { formatCost, formatTokens } from "@/lib/format";
import { SPEC_STATUS_TONE, formatSeconds, toSpecReadView } from "@/components/RunTraceDrawer/helpers";
import { s } from "@/components/RunTraceDrawer/styles";
import { TraceSection } from "@/components/RunTraceDrawer/_components/TraceSection/TraceSection";
import { ToolCallRow } from "@/components/RunTraceDrawer/_components/ToolCallRow/ToolCallRow";
import { PromptBlock } from "@/components/RunTraceDrawer/_components/PromptBlock/PromptBlock";
import { FindingsSection } from "@/components/RunTraceDrawer/_components/FindingsSection/FindingsSection";
import { ModelCallsSection } from "@/components/RunTraceDrawer/_components/ModelCallsSection/ModelCallsSection";
import { GroundingSection } from "@/components/RunTraceDrawer/_components/GroundingSection/GroundingSection";
import { SuppressedSection } from "@/components/RunTraceDrawer/_components/SuppressedSection/SuppressedSection";
import { CiProvenanceRows } from "@/components/RunTraceDrawer/_components/CiProvenanceRows/CiProvenanceRows";
import { Row, Stat } from "@/components/RunTraceDrawer/_components/atoms";

/** `findings` omitted: the run was opened by id only, and the Findings section is left out. */
export function TraceBody({ trace, findings }: { trace: RunTrace; findings?: FindingRecord[] }) {
  const t = useTranslations("runs");
  const stats = trace.stats;
  const tokensOf = (block: string) => trace.prompt_tokens?.[block];
  // The Memory block lists what was pulled (kind · scope and the content), as plain text. Traces from
  // before memory selection have no kind/scope: they fall back to the text that went into the prompt.
  const memoryText =
    trace.memory_pulled.length > 0
      ? trace.memory_pulled
          .map((m) =>
            m.kind && m.scope ? t("trace.memoryBlock.entry", { kind: m.kind, scope: m.scope, text: m.text }) : m.text,
          )
          .join("\n\n")
      : trace.prompt_assembly.memory;
  return (
    <>
      <TraceSection icon="Settings" title={t("trace.configuration")}>
        <div style={s.configList}>
          <Row label={t("trace.config.model")}>
            <span className="mono" style={s.configModel}>
              {trace.config.model}
            </span>
          </Row>
          <Row label={t("trace.config.provider")}>
            <span className="mono" style={s.configProvider}>
              {trace.config.provider ?? "—"}
            </span>
          </Row>
          {/* A CI run: where and with what it ran (CI-AC36). */}
          {trace.config.source === "ci" && <CiProvenanceRows config={trace.config} />}
          <Row label={t("trace.config.memoryPulled")}>
            <span>{t("trace.config.items", { count: trace.memory_pulled.length })}</span>
          </Row>
          <Row label={t("trace.config.specsRead")}>
            <div style={s.specsWrap}>
              {trace.specs_read.length === 0 ? (
                <span style={s.specsNone}>{t("trace.config.none")}</span>
              ) : (
                trace.specs_read.map((entry, i) => {
                  const sp = toSpecReadView(entry);
                  const tone = sp.status ? SPEC_STATUS_TONE[sp.status] : null;
                  return (
                    <div key={`${sp.path}-${i}`} style={s.specRow}>
                      <span className="mono" style={s.spec}>
                        {sp.path}
                      </span>
                      {sp.tokens != null && (
                        <span style={s.specTokens}>{t("trace.config.specTokens", { count: sp.tokens })}</span>
                      )}
                      {sp.status && tone && (
                        <Badge color={tone.color} bg={tone.bg}>
                          {t(`trace.config.specStatus.${sp.status}`)}
                        </Badge>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </Row>
        </div>
      </TraceSection>

      <TraceSection
        icon="Gauge"
        title={t("trace.stats")}
        right={
          <Badge color="var(--ok)" bg="var(--ok-bg)" icon="Check">
            {stats.grounding}
          </Badge>
        }
      >
        <div style={s.statsRow}>
          <Stat label={t("trace.stat.duration")} val={formatSeconds(stats.duration_ms)} />
          <Stat label={t("trace.stat.tokens")} val={formatTokens(stats.tokens_in, stats.tokens_out)} />
          <Stat label={t("trace.stat.cost")} val={formatCost(stats.cost_usd)} />
          <Stat label={t("trace.stat.findings")} val={stats.findings} />
        </div>
      </TraceSection>

      {trace.calls && trace.calls.length > 0 && <ModelCallsSection calls={trace.calls} />}

      {trace.grounding_dropped && <GroundingSection grounding={stats.grounding} dropped={trace.grounding_dropped} />}

      {trace.suppressed && trace.suppressed.length > 0 && <SuppressedSection suppressed={trace.suppressed} />}

      {findings && <FindingsSection findings={findings} />}

      <TraceSection icon="FileText" title={t("trace.promptAssembly")} defaultOpen={false}>
        <PromptBlock
          label={t("trace.prompt.system")}
          text={trace.prompt_assembly.system}
          color={PROMPT_COLORS.system}
          tokens={tokensOf("system")}
        />
        {trace.prompt_assembly.skills != null && (
          <PromptBlock
            label={t("trace.prompt.skills")}
            text={trace.prompt_assembly.skills}
            color={PROMPT_COLORS.skills}
            tokens={tokensOf("skills")}
          />
        )}
        {memoryText != null && (
          <PromptBlock
            label={t("trace.prompt.memory")}
            text={memoryText}
            color={PROMPT_COLORS.memory}
            tokens={tokensOf("memory")}
          />
        )}
        {trace.prompt_assembly.repo_map != null && (
          <PromptBlock
            label={t("trace.prompt.repoMap")}
            text={trace.prompt_assembly.repo_map}
            color={PROMPT_COLORS.repoMap}
            tokens={tokensOf("repo_map")}
          />
        )}
        {trace.prompt_assembly.specs != null && (
          <PromptBlock
            label={t("trace.prompt.specs")}
            text={trace.prompt_assembly.specs}
            color={PROMPT_COLORS.specs}
            tokens={tokensOf("specs")}
          />
        )}
        {trace.prompt_assembly.callers != null && (
          <PromptBlock
            label={t("trace.prompt.callers")}
            text={trace.prompt_assembly.callers}
            color={PROMPT_COLORS.callers}
            tokens={tokensOf("callers")}
          />
        )}
        <PromptBlock
          label={t("trace.prompt.user")}
          text={trace.prompt_assembly.user}
          color={PROMPT_COLORS.user}
          tokens={tokensOf("user")}
        />
      </TraceSection>

      <TraceSection
        icon="Wrench"
        title={t("trace.toolCalls")}
        right={<Badge color="var(--text-muted)">{trace.tool_calls.length}</Badge>}
      >
        {trace.tool_calls.length === 0 ? (
          <span style={s.noToolCalls}>{t("trace.noToolCalls")}</span>
        ) : (
          trace.tool_calls.map((tc, i) => <ToolCallRow key={i} tc={tc} />)
        )}
      </TraceSection>

      <TraceSection icon="Code" title={t("trace.rawOutput")} defaultOpen={false}>
        <pre className="mono" style={s.rawPre}>
          {trace.raw_output || "—"}
        </pre>
      </TraceSection>
    </>
  );
}
