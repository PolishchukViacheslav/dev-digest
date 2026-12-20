/* RunTraceDrawer — A5 Run Trace + Live Log drawer (720px). Ported from
   screen_trace.jsx. Tabs: Trace (Configuration / Stats / Model calls / Grounding / Suppressed /
   Prompt assembly / Tool calls / Raw output) and Live log (SSE via useRunEvents → LiveLogStream,
   which has client-side Filter-input search). Shared by the PR page and the Multi-Agent Review
   page; the footer offers "Stop run" while the run is live. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Drawer, LiveLogStream, Tabs, type LogLine } from "@devdigest/ui";
import type { FindingRecord } from "@devdigest/shared";
import { useRunTrace } from "@/lib/hooks/trace";
import { useCancelRun, useRunEvents } from "@/lib/hooks/reviews";
import { DRAWER_WIDTH, LOG_HEIGHT, RAW_COPIED_MS, TABS } from "@/components/RunTraceDrawer/constants";
import { eventsToLog, traceLog } from "@/components/RunTraceDrawer/helpers";
import { s } from "@/components/RunTraceDrawer/styles";
import { TraceBody } from "@/components/RunTraceDrawer/_components/TraceBody/TraceBody";
import { useCopyToClipboard } from "@/components/RunTraceDrawer/useCopyToClipboard";

export interface RunTraceDrawerProps {
  runId: string;
  /** Title context (agent name / PR number). */
  agentName?: string | null;
  prNumber?: number | null;
  /** Persisted findings of this run (the Findings section). Omitted: the section is not shown (a page
   *  that opens a run by id only, e.g. from `?trace=`, has no findings to list). */
  findings?: FindingRecord[];
  /** When true, the drawer defaults to the live log and streams SSE. */
  running?: boolean;
  onClose: () => void;
}

/**
 * Run Trace + Live Log drawer. While `running`, the Live-log tab streams events
 * over SSE (useRunEvents). The Trace tab loads the persisted single-document
 * RunTrace (useRunTrace) once the run completes (or for historical runs).
 */
export function RunTraceDrawer({
  runId,
  agentName,
  prNumber,
  findings,
  running = false,
  onClose,
}: RunTraceDrawerProps) {
  const t = useTranslations("runs");
  const [tab, setTab] = React.useState<string>(running ? "log" : "trace");
  const { events, running: liveRunning } = useRunEvents(running ? [runId] : []);
  // Load the persisted trace once we're not (or no longer) running.
  const stillRunning = running && liveRunning;
  const { data: trace, isLoading, refetch: refetchTrace } = useRunTrace(runId, !stillRunning);

  // The server saves the trace when the run completes. If it was requested earlier (the
  // live stream dropped for a moment) the 404 is cached, so fetch it again once the
  // server reports the run finished.
  const wasRunning = React.useRef(running);
  React.useEffect(() => {
    if (wasRunning.current && !running) void refetchTrace();
    wasRunning.current = running;
  }, [running, refetchTrace]);

  // Copy the model's raw output to the clipboard (footer button), with a brief
  // visual confirmation. Disabled until the trace (and its raw output) loads.
  const { copied: rawCopied, copy } = useCopyToClipboard(RAW_COPIED_MS);
  // "Stop run" cancels only this agent run (the other agents of its multi-agent run keep going).
  const cancel = useCancelRun();
  const copyRaw = () => {
    if (trace?.raw_output) void copy(trace.raw_output);
  };

  const log: LogLine[] = eventsToLog(events);
  // When historical, fall back to the trace's persisted log for the Live-log tab.
  const persistedLog: LogLine[] = traceLog(trace);
  const shownLog = running ? log : persistedLog;

  // Opened by run id only (`?trace=`), the PR number comes from the trace itself.
  const pr = prNumber ?? trace?.config.pr ?? null;
  const prCtx = pr != null ? `${t("drawer.pr", { number: pr })} · ` : "";
  const subtitle = `${prCtx}${stillRunning ? t("drawer.running") : t("drawer.completed")}`;

  return (
    <Drawer
      width={DRAWER_WIDTH}
      title={t("drawer.title", { agent: agentName ?? trace?.config.agent ?? t("drawer.run") })}
      subtitle={subtitle}
      onClose={onClose}
      footer={
        <div style={s.footer}>
          {stillRunning && (
            <Button
              kind="danger"
              size="sm"
              icon="X"
              loading={cancel.isPending}
              onClick={() => cancel.mutate(runId)}
            >
              {t("drawer.stopRun")}
            </Button>
          )}
          <Button
            kind="secondary"
            size="sm"
            icon={rawCopied ? "Check" : "Copy"}
            onClick={copyRaw}
            disabled={!trace?.raw_output}
          >
            {rawCopied ? t("drawer.copied") : t("drawer.copyRawOutput")}
          </Button>
        </div>
      }
    >
      <Tabs tabs={[...TABS]} value={tab} onChange={setTab} pad="0" />
      <div style={s.tabBody}>
        {tab === "trace" ? (
          isLoading && !trace ? (
            <div style={s.emptyNote}>
              {stillRunning ? t("drawer.tracePending") : t("drawer.loadingTrace")}
            </div>
          ) : trace ? (
            <TraceBody trace={trace} findings={findings} />
          ) : (
            <div style={s.emptyNote}>{t("drawer.noTrace")}</div>
          )
        ) : (
          <LiveLogStream log={shownLog} running={stillRunning} height={LOG_HEIGHT} />
        )}
      </div>
    </Drawer>
  );
}

export default RunTraceDrawer;
