import { describe, it, expect } from "vitest";
import { act, screen, within } from "@testing-library/react";
import type { QueryClient } from "@tanstack/react-query";
import { mockApi } from "@/test/mockApi";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { createQueryClient } from "./queryClient";
import { repoMutations } from "./queries/repoMutations";
import { repoQueries } from "./queries/repoQueries";

/* The app's global error policy (src/lib/queryClient.ts): every failure is reported once, by
   a toast, unless the caller shows it inline; failing reads toast only when the API is down. */

const errorReply = (status: number, message: string) => () => jsonResponse({ error: { message } }, status);
const apiDown = () => Promise.reject(new TypeError("fetch failed"));

/** The app's QueryClient (no retry delay) with the toast region mounted. */
function setup(): QueryClient {
  const queryClient = createQueryClient({ retryDelay: 0 });
  renderWithProviders(<div />, { queryClient });
  return queryClient;
}

const toasts = () => within(screen.getByRole("status"));
/** Runs a request outside React (as a background refetch would); the toast it raises renders in act. */
const settle = (request: Promise<unknown>) =>
  act(() =>
    request.then(
      () => undefined,
      () => undefined,
    ),
  );
const fetchRepos = (qc: QueryClient) => settle(qc.fetchQuery(repoQueries.list()));
const deleteRepo = (qc: QueryClient) =>
  settle(qc.getMutationCache().build(qc, repoMutations.remove()).execute({ repoId: "r1" }));
const addRepo = (qc: QueryClient) =>
  settle(
    qc.getMutationCache().build(qc, repoMutations.add()).execute({ url: "https://github.com/acme/api" }),
  );

describe("global error policy — queries", () => {
  it("a 5xx is retried once, then reported in one toast", async () => {
    const calls = mockApi({ "GET /repos": errorReply(500, "Database unavailable") });
    const qc = setup();
    await fetchRepos(qc);
    expect(calls).toHaveLength(2);
    expect(toasts().getAllByText("Database unavailable")).toHaveLength(1);
  });

  it("an unreachable API is reported too", async () => {
    mockApi({ "GET /repos": apiDown });
    const qc = setup();
    await fetchRepos(qc);
    expect(toasts().getAllByText(/Cannot reach the DevDigest engine/)).toHaveLength(1);
  });

  it("a 4xx is not retried and stays silent: the screen shows its own empty or not-found state", async () => {
    const calls = mockApi({ "GET /repos": errorReply(404, "Not found") });
    const qc = setup();
    await fetchRepos(qc);
    expect(calls).toHaveLength(1);
    expect(toasts().queryByText("Not found")).toBeNull();
  });
});

describe("global error policy — mutations", () => {
  it("a failed action is reported in one toast", async () => {
    mockApi({ "DELETE /repos/r1": errorReply(409, "Repository is being indexed") });
    const qc = setup();
    await deleteRepo(qc);
    expect(toasts().getAllByText("Repository is being indexed")).toHaveLength(1);
  });

  it("an action whose form shows the error inline (meta.inlineError) doesn't toast", async () => {
    const calls = mockApi({ "POST /repos": errorReply(409, "Repository already added") });
    const qc = setup();
    await addRepo(qc);
    expect(calls).toHaveLength(1);
    expect(toasts().queryByText("Repository already added")).toBeNull();
  });
});
