import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ConventionCandidate, ConventionList, ConventionSkillDraft } from "@devdigest/shared";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { CreateSkillModal } from "./CreateSkillModal";

const REPO = "11111111-1111-4111-8111-111111111111";

const accepted = (id: string, rule: string, category: string): ConventionCandidate => ({
  id,
  rule,
  evidence_path: `src/${id}.ts`,
  evidence_snippet: "const x = 1;",
  confidence: 0.9,
  accepted: true,
  status: "accepted",
  category,
  evidence_start_line: 1,
  evidence_end_line: 1,
  created_at: "2026-11-30T00:00:00.000Z",
});

const A = accepted("a1", "Errors go through toast with MESSAGES fallbacks", "error handling");
const B = accepted("b2", "HTTP goes through the shared api instance", "api layer");

function mockApi() {
  const draftQueries: string[] = [];
  const created: unknown[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL, init?: RequestInit) => {
      const u = new URL(String(url));
      if (u.pathname === `/repos/${REPO}/conventions`) {
        return jsonResponse({ candidates: [A, B], last_scan_at: A.created_at } satisfies ConventionList);
      }
      if (u.pathname === `/repos/${REPO}/conventions/skill-draft`) {
        const ids = u.searchParams.get("ids");
        draftQueries.push(ids ?? "");
        const picked = ids ? [A, B].filter((c) => ids.split(",").includes(c.id)) : [A, B];
        return jsonResponse({
          name: ids ? "repo-conventions-api-layer" : "repo-conventions",
          description: `${picked.length} house conventions`,
          body: `# skill\n\n${picked.map((c) => `- ${c.rule}`).join("\n")}`,
          convention_ids: picked.map((c) => c.id),
        } satisfies ConventionSkillDraft);
      }
      if (u.pathname === `/repos/${REPO}/conventions/skill` && init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as { name: string };
        created.push(body);
        return jsonResponse({ id: "s1", name: body.name, type: "convention", source: "extracted" }, 201);
      }
      return jsonResponse({ error: { message: "not found" } }, 404);
    }),
  );
  return { draftQueries, created };
}

afterEach(() => vi.unstubAllGlobals());

describe("Create skill from conventions", () => {
  it("builds a skill from a subset of accepted conventions", async () => {
    const { draftQueries, created } = mockApi();
    const onClose = vi.fn();
    renderWithProviders(<CreateSkillModal repoId={REPO} repoName="acme/blog" onClose={onClose} />);

    // whole accepted set first
    expect(await screen.findByDisplayValue("repo-conventions")).toBeInTheDocument();
    expect((screen.getByRole("textbox", { name: /Skill body/ }) as HTMLTextAreaElement).value).toContain(
      A.rule,
    );

    // untick A → the draft is rebuilt from B only
    await userEvent.click(screen.getByRole("checkbox", { name: A.rule }));
    expect(await screen.findByDisplayValue("repo-conventions-api-layer")).toBeInTheDocument();
    expect(draftQueries).toContain("b2");
    const body = (screen.getByRole("textbox", { name: /Skill body/ }) as HTMLTextAreaElement).value;
    expect(body).toContain(B.rule);
    expect(body).not.toContain(A.rule);

    await userEvent.click(screen.getByRole("button", { name: /Create skill/ }));
    await waitFor(() =>
      expect(created).toEqual([
        expect.objectContaining({
          convention_ids: ["b2"],
          name: "repo-conventions-api-layer",
          enabled: false,
        }),
      ]),
    );
    expect(onClose).toHaveBeenCalled();
  });
});
