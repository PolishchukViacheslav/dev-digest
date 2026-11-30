import React from "react";
import type { RunEvent } from "@devdigest/shared";
import { apiPath, apiUrl } from "../api";
import { notify } from "../toast";

/** SSE `event:` names the server uses (one per RunEvent kind). */
const RUN_EVENT_KINDS = ["info", "tool", "result", "error"] as const;

/**
 * Subscribe to a run's SSE event stream. Returns the accumulated RunEvents and a
 * `running` flag: true while at least one stream is connected (or connecting).
 * Live status for the RunReviewDropdown / Live Log. Multiple runIds are subscribed
 * in parallel.
 *
 * The server closes a stream when its run completes, so a transport error usually
 * means "done" and flips `running` to false (RunStatus then refreshes the PR data).
 * After a dropped connection EventSource reconnects by itself; the server replays the
 * run's whole log on every connect, so events are de-duplicated by `seq`. Callers stop
 * the stream by removing the run id (the active-runs poll does that once the run ends).
 */
export function useRunEvents(runIds: string[]) {
  const [events, setEvents] = React.useState<RunEvent[]>([]);
  // Running from the first render, so callers don't treat the run as finished (and, in
  // the trace drawer, request a trace that doesn't exist yet) before the effect runs.
  const [running, setRunning] = React.useState(runIds.length > 0);
  const key = runIds.join(",");

  React.useEffect(() => {
    const ids = key ? key.split(",") : [];
    if (ids.length === 0) return;
    setEvents([]);
    setRunning(true);
    const seen = new Set<string>();
    const connected = new Set<string>(ids);

    const sources = ids.map((runId) => {
      const es = new EventSource(apiUrl(apiPath`/runs/${runId}/events`));
      const onMsg = (ev: MessageEvent) => {
        let parsed: RunEvent;
        try {
          parsed = JSON.parse(ev.data) as RunEvent;
        } catch {
          return; // non-JSON keepalive frame
        }
        const id = `${runId}:${parsed.seq}`;
        if (seen.has(id)) return; // replayed after a reconnect
        seen.add(id);
        setEvents((prev) => [...prev, parsed]);
        // Runtime agent failures arrive as SSE `error` events (not as a
        // mutation/query error), so the global error toast never sees them —
        // surface them here so the user gets a notification without a reload.
        if (parsed.kind === "error" && parsed.msg) notify.error(parsed.msg);
      };
      es.onmessage = onMsg;
      for (const kind of RUN_EVENT_KINDS) es.addEventListener(kind, onMsg as EventListener);
      es.onopen = () => {
        connected.add(runId);
        setRunning(true);
      };
      es.onerror = (ev) => {
        // A log line of kind "error" is sent as `event: error`, which EventSource also
        // hands to onerror. It is a message (handled by onMsg above), not a failure.
        if (ev instanceof MessageEvent) return;
        // A real transport error: the run finished (the server closed the stream) or the
        // connection dropped. EventSource retries unless it gave up (readyState CLOSED).
        connected.delete(runId);
        if (connected.size === 0) setRunning(false);
      };
      return es;
    });

    return () => {
      for (const es of sources) es.close();
      setRunning(false);
    };
  }, [key]);

  return { events, running };
}
