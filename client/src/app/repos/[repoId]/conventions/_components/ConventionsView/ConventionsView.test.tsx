import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ConventionCandidate, ConventionList } from "@devdigest/shared";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { ConventionsView } from "./ConventionsView";

const REPO = "11111111-1111-4111-8111-111111111111";

const candidate: ConventionCandidate = {
  id: "c1",
  rule: "HTTP calls go through the shared api instance",
  evidence_path: "src/api/client.ts",
  evidence_snippet: "export const api = axios.create({ baseURL });",
  confidence: 0.82,
  accepted: false,
  status: "pending",
  category: "api layer",
  evidence_start_line: 3,
  evidence_end_line: 4,
  created_at: "2026-11-30T00:00:00.000Z",
};

/** Fake API for the page; returns the PATCH bodies it received. */
function mockApi(initial: ConventionList) {
  const patches: unknown[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL, init?: RequestInit) => {
      const path = new URL(String(url)).pathname;
      if (path === `/repos/${REPO}/conventions`) return jsonResponse(initial);
      if (path === `/repos/${REPO}/conventions/extract` && init?.method === "POST") {
        return jsonResponse({
          candidates: [candidate],
          last_scan_at: candidate.created_at,
          scan: {
            sample_files: ["src/api/client.ts"],
            proposed: 3,
            dropped_no_evidence: 2,
            skipped_duplicates: 0,
          },
        } satisfies ConventionList);
      }
      if (path === `/conventions/${candidate.id}` && init?.method === "PATCH") {
        const body = JSON.parse(String(init.body)) as { status: ConventionCandidate["status"] };
        patches.push(body);
        return jsonResponse({ ...candidate, status: body.status, accepted: body.status === "accepted" });
      }
      return jsonResponse({ error: { message: "not found" } }, 404);
    }),
  );
  return patches;
}

afterEach(() => vi.unstubAllGlobals());

describe("Conventions page", () => {
  it("shows the empty state, runs an extraction and lists candidates with their evidence", async () => {
    mockApi({ candidates: [], last_scan_at: null });
    renderWithProviders(<ConventionsView repoId={REPO} />);

    expect(await screen.findByText("No conventions extracted yet")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Run extraction/ }));

    expect(await screen.findByText(candidate.rule)).toBeInTheDocument();
    expect(screen.getByText("src/api/client.ts:3-4")).toBeInTheDocument();
    expect(screen.getByText("82% confidence")).toBeInTheDocument();
    // what the code dropped is visible, not hidden
    expect(screen.getByText(/2 dropped by code/)).toBeInTheDocument();
  });

  it("accepts and rejects a candidate", async () => {
    const patches = mockApi({ candidates: [candidate], last_scan_at: candidate.created_at });
    renderWithProviders(<ConventionsView repoId={REPO} />);

    await userEvent.click(await screen.findByRole("button", { name: /^Accept$/ }));
    await waitFor(() => expect(patches).toEqual([{ status: "accepted" }]));
    expect(await screen.findByText("1 of 1 accepted")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /Reject/ }));
    await waitFor(() => expect(patches).toEqual([{ status: "accepted" }, { status: "rejected" }]));
  });
});
