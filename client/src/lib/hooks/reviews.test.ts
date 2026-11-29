import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { RunEvent } from "@devdigest/shared";
import { useRunEvents } from "./reviews";

type Listener = (ev: Event) => void;

/** Minimal EventSource (jsdom has none). Like the real one, `onerror` is just the
 *  "error" listener: it gets both a server `event: error` message and a transport error. */
class FakeEventSource {
  static instances: FakeEventSource[] = [];
  onmessage: Listener | null = null;
  onopen: Listener | null = null;
  onerror: Listener | null = null;
  closed = false;
  private listeners = new Map<string, Listener[]>();

  constructor(readonly url: string) {
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, fn: Listener) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }

  close() {
    this.closed = true;
  }

  private dispatch(type: string, ev: Event) {
    for (const fn of this.listeners.get(type) ?? []) fn(ev);
    if (type === "error") this.onerror?.(ev);
    if (type === "open") this.onopen?.(ev);
  }

  /** The server sends `event: <kind>` with the RunEvent as data. */
  send(event: RunEvent) {
    this.dispatch(event.kind, new MessageEvent(event.kind, { data: JSON.stringify(event) }));
  }

  /** The connection closes or drops (a plain Event, no data). */
  drop() {
    this.dispatch("error", new Event("error"));
  }

  reconnect() {
    this.dispatch("open", new Event("open"));
  }
}

/** The n-th EventSource the hook opened. */
function source(n = 0): FakeEventSource {
  const es = FakeEventSource.instances[n];
  if (!es) throw new Error(`no EventSource #${n}`);
  return es;
}

const ev = (runId: string, seq: number, kind: RunEvent["kind"], msg: string): RunEvent => ({
  runId,
  seq,
  kind,
  msg,
  t: "10:00:00",
});

beforeEach(() => {
  FakeEventSource.instances = [];
  vi.stubGlobal("EventSource", FakeEventSource);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("useRunEvents", () => {
  it("treats a server `error` log line as a message, not as the end of the stream", () => {
    const { result } = renderHook(() => useRunEvents(["r1"]));
    const es = source();

    act(() => {
      es.send(ev("r1", 1, "info", "Reviewing src/config.ts"));
      es.send(ev("r1", 2, "error", "review_file failed (timeout)"));
      es.send(ev("r1", 3, "info", "Retrying"));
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
    const es = source();

    act(() => es.send(ev("r1", 1, "info", "Loading diff")));
    act(() => es.drop());
    expect(result.current.running).toBe(false);
    expect(es.closed).toBe(false); // left open so EventSource can reconnect

    // The server replays the run's whole log on every connect.
    act(() => {
      es.reconnect();
      es.send(ev("r1", 1, "info", "Loading diff"));
      es.send(ev("r1", 2, "result", "2 findings"));
    });
    expect(result.current.running).toBe(true);
    expect(result.current.events.map((e) => e.msg)).toEqual(["Loading diff", "2 findings"]);
  });

  it("runs until every stream has ended, and closes the streams on unmount", () => {
    const { result, unmount } = renderHook(() => useRunEvents(["r1", "r2"]));
    const [first, second] = [source(0), source(1)];

    act(() => first.drop());
    expect(result.current.running).toBe(true);
    act(() => second.drop());
    expect(result.current.running).toBe(false);

    unmount();
    expect(first.closed && second.closed).toBe(true);
  });
});
