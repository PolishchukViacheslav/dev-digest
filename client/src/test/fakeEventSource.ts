/* A minimal EventSource for tests: jsdom has none. setup.ts installs it globally, so a hook
   that opens a run stream never reaches the network; a test drives the stream it opened. */
import type { RunEvent } from "@devdigest/shared";

type Listener = (ev: Event) => void;

/** Like the real one, `onerror` is just the "error" listener: it gets both a server
 *  `event: error` message and a transport error. */
export class FakeEventSource {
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

/** The n-th stream opened in the current test. */
export function eventSource(n = 0): FakeEventSource {
  const es = FakeEventSource.instances[n];
  if (!es) throw new Error(`no EventSource #${n}`);
  return es;
}

/** The streams opened in the current test whose URL is still open. */
export function openEventSourceUrls(): string[] {
  return FakeEventSource.instances.filter((es) => !es.closed).map((es) => es.url);
}

export const runEvent = (runId: string, seq: number, kind: RunEvent["kind"], msg: string): RunEvent => ({
  runId,
  seq,
  kind,
  msg,
  t: "10:00:00",
});
