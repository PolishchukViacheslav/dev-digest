/* mockApi — fakes the DevDigest API at the network edge (`fetch`), so components run their
   real hooks, factories and QueryClient. Pair it with renderWithProviders. */
import { vi } from "vitest";
import { jsonResponse } from "./utils";

/** One request a test made, as the fake API saw it. */
export interface ApiCall {
  method: string;
  /** Path as sent (still URL-encoded), without the query string. */
  path: string;
  /** Parsed JSON body, if any. */
  body: unknown;
}

/** A JSON body (200), a Response, or a function of the request returning either (or a promise). */
type Reply = unknown;

/**
 * Stub `fetch` with routes keyed `"METHOD /path"`, e.g. `{ "GET /agents": [agent] }`.
 * A function reply gets the request: `{ "POST /runs/r1/cancel": () => jsonResponse(err, 409) }`;
 * return `undefined` for a 204, or a never-settling promise for a request still in flight.
 * A request no route matches goes on to the fetch underneath (setup.ts rejects it and fails
 * the test). Returns every request made, in order.
 */
export function mockApi(routes: Record<string, Reply>): ApiCall[] {
  const calls: ApiCall[] = [];
  const unanswered = globalThis.fetch;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = init?.method ?? "GET";
      const route = `${method} ${url.pathname}`;
      if (!(route in routes)) return unanswered(input, init);
      const call: ApiCall = {
        method,
        path: url.pathname,
        body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
      };
      calls.push(call);
      const reply = routes[route];
      const value: unknown = typeof reply === "function" ? await reply(call) : reply;
      if (value instanceof Response) return value;
      return value === undefined ? new Response(null, { status: 204 }) : jsonResponse(value);
    }),
  );
  return calls;
}
