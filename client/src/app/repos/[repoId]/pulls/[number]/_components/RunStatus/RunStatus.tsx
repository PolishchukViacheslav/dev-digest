/* RunStatus — live SSE status for in-flight review runs. Subscribes to the
   run event streams and renders the shared LiveLogStream. */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { LiveLogStream, type LogLine } from "@devdigest/ui";
import { useRunEvents } from "../../../../../../../lib/hooks/reviews";
import { LOG_HEIGHT } from "./constants";
import { s } from "./styles";

export function RunStatus({
  runIds,
  onDone,
  multiRunId = null,
}: {
  runIds: string[];
  onDone?: () => void;
  /** Multi-agent run the live runs belong to: its results view is one click away while they run. */
  multiRunId?: string | null;
}) {
  const t = useTranslations("prReview");
  const { events, running } = useRunEvents(runIds);

  // "The stream ended" is an event: call onDone once per running → stopped edge. The
  // parent passes a new onDone on every render, so it must not be an effect dependency
  // (it used to re-fire the refetches on each parent render after the stream ended).
  // Latest-callback ref instead of React.useEffectEvent: the React that Next 15.5 bundles for
  // the app router has no useEffectEvent (vitest uses node_modules React 19.3, which does), so
  // the component threw "useEffectEvent is not a function" the moment a run started.
  const wasRunning = React.useRef(false);
  const onDoneRef = React.useRef(onDone);
  React.useEffect(() => {
    onDoneRef.current = onDone;
  });
  const fireDone = () => onDoneRef.current?.();
  React.useEffect(() => {
    if (running) {
      wasRunning.current = true;
    } else if (wasRunning.current) {
      wasRunning.current = false;
      fireDone();
    }
  }, [running]);

  if (runIds.length === 0) return null;

  const log: LogLine[] = events.map((e) => ({
    t: e.t,
    k: e.kind as LogLine["k"],
    m: e.msg,
  }));

  return (
    <div style={s.wrap}>
      {multiRunId && (
        <Link href={`/multi-agent?run=${encodeURIComponent(multiRunId)}`} style={s.multiRunLink}>
          {t("runReview.multiRunLink")}
        </Link>
      )}
      <LiveLogStream
        log={log}
        running={running}
        height={LOG_HEIGHT}
        elapsedLabel={running ? t("runStatus.elapsed", { count: runIds.length }) : undefined}
      />
    </div>
  );
}
