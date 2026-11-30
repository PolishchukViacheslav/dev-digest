import { describe, it, expect } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { API_BASE } from "@/lib/env";
import { eventSource, runEvent } from "@/test/fakeEventSource";
import { useRunEvents } from "./useRunEvents";

describe("useRunEvents", () => {
  it("treats a server `error` log line as a message, not as the end of the stream", () => {
    const { result } = renderHook(() => useRunEvents(["r1"]));
    const es = eventSource();

    act(() => {
      es.send(runEvent("r1", 1, "info", "Reviewing src/config.ts"));
      es.send(runEvent("r1", 2, "error", "review_file failed (timeout)"));
      es.send(runEvent("r1", 3, "info", "Retrying"));
    });

    expect(result.current.events.map((e) => e.msg)).toEqual([
      "Reviewing src/config.ts",
      "review_file failed (timeout)",
      "Retrying",
    ]);
    expect(result.current.running).toBe(true);
    expect(es.closed).toBe(false);
  });

  it("stops running when the connection drops and resumes on reconnect without repeating events", () => {
    const { result } = renderHook(() => useRunEvents(["r1"]));
    const es = eventSource();

    act(() => es.send(runEvent("r1", 1, "info", "Loading diff")));
    act(() => es.drop());
    expect(result.current.running).toBe(false);
    expect(es.closed).toBe(false); // left open so EventSource can reconnect

    // The server replays the run's whole log on every connect.
    act(() => {
      es.reconnect();
      es.send(runEvent("r1", 1, "info", "Loading diff"));
      es.send(runEvent("r1", 2, "result", "2 findings"));
    });
    expect(result.current.running).toBe(true);
    expect(result.current.events.map((e) => e.msg)).toEqual(["Loading diff", "2 findings"]);
  });

  it("runs until every stream has ended, and closes the streams on unmount", () => {
    const { result, unmount } = renderHook(() => useRunEvents(["r1", "r2"]));
    const [first, second] = [eventSource(0), eventSource(1)];

    act(() => first.drop());
    expect(result.current.running).toBe(true);
    act(() => second.drop());
    expect(result.current.running).toBe(false);

    unmount();
    expect(first.closed && second.closed).toBe(true);
  });

  it("opens one stream per run, with the run id encoded into the URL", () => {
    renderHook(() => useRunEvents(["r1", "../settings?"]));
    expect([eventSource(0).url, eventSource(1).url]).toEqual([
      `${API_BASE}/runs/r1/events`,
      `${API_BASE}/runs/..%2Fsettings%3F/events`,
    ]);
  });
});
