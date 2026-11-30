import { describe, it, expect, vi } from "vitest";
import { jsonResponse } from "@/test/utils";
import { ApiError, api, apiPath, apiUrl } from "./api";
import { API_BASE } from "./env";

/** Stub fetch with one reply and return the mock, typed so its calls can be read. */
function stubFetch(reply: () => Promise<Response>) {
  const fetchMock = vi.fn((_url: string, _init?: RequestInit) => reply());
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("apiPath", () => {
  it("encodes every interpolated value, so an id can't add path segments or a query string", () => {
    expect(apiPath`/repos/${"../x?"}/pulls`).toBe("/repos/..%2Fx%3F/pulls");
    expect(apiPath`/runs/${"../../settings/secrets-status?"}/trace`).toBe(
      "/runs/..%2F..%2Fsettings%2Fsecrets-status%3F/trace",
    );
    expect(apiPath`/findings/${"f 1"}/${"accept"}`).toBe("/findings/f%201/accept");
    expect(apiPath`/pulls/${42}`).toBe("/pulls/42");
    expect(apiPath`/settings`).toBe("/settings");
  });

  it("apiUrl prefixes the API base", () => {
    expect(apiUrl("/runs/r1/events")).toBe(`${API_BASE}/runs/r1/events`);
  });
});

describe("apiFetch", () => {
  it("requests API_BASE + path and returns the JSON body", async () => {
    const fetchMock = stubFetch(async () => jsonResponse([{ id: "r1" }]));
    await expect(api.get("/repos")).resolves.toEqual([{ id: "r1" }]);
    expect(fetchMock).toHaveBeenCalledWith(`${API_BASE}/repos`, { headers: {} });
  });

  it("sends a JSON body with its content type, and no content type without a body", async () => {
    const fetchMock = stubFetch(async () => jsonResponse({}));
    await api.post("/repos", { url: "https://github.com/acme/api" });
    await api.post("/repos/r1/refresh");
    await api.del("/repos/r1");

    const [withBody, withoutBody, del] = fetchMock.mock.calls.map(([, init]) => init);
    expect(withBody).toEqual({
      method: "POST",
      body: '{"url":"https://github.com/acme/api"}',
      headers: { "content-type": "application/json" },
    });
    // Fastify rejects a JSON content type with an empty body.
    expect(withoutBody).toEqual({ method: "POST", body: undefined, headers: {} });
    expect(del).toEqual({ method: "DELETE", headers: {} });
  });

  it("returns undefined for 204 No Content", async () => {
    stubFetch(async () => new Response(null, { status: 204 }));
    await expect(api.del("/runs/r1")).resolves.toBeUndefined();
  });

  it("turns the server's error body into an ApiError with status, code, message and details", async () => {
    stubFetch(async () =>
      jsonResponse(
        { error: { code: "conflict", message: "Repository already added", details: { id: "r1" } } },
        409,
      ),
    );
    const error = await api.post("/repos", { url: "x" }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 409,
      code: "conflict",
      message: "Repository already added",
      details: { id: "r1" },
    });
  });

  it("falls back to the status line when the error body isn't JSON", async () => {
    stubFetch(
      async () => new Response("<html>Bad Gateway</html>", { status: 502, statusText: "Bad Gateway" }),
    );
    await expect(api.get("/repos")).rejects.toMatchObject({
      status: 502,
      message: "502 Bad Gateway",
      code: undefined,
    });
  });

  it("reports an unreachable API as status 0 (network_error)", async () => {
    stubFetch(() => Promise.reject(new TypeError("fetch failed")));
    await expect(api.get("/repos")).rejects.toMatchObject({
      status: 0,
      code: "network_error",
      message: `Cannot reach the DevDigest engine at ${API_BASE}. Is the API running?`,
    });
  });
});
