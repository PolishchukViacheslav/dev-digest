import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AgentSkillLink, Skill, SkillType } from "@devdigest/shared";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { SkillsTab } from "./SkillsTab";

const AGENT_ID = "ag1";

const skill = (name: string, type: SkillType, enabled = true): Skill => ({
  id: `id-${name}`,
  name,
  description: "",
  type,
  source: "manual",
  body: `# ${name}`,
  enabled,
  version: 1,
});

const SKILLS = [
  skill("security-rubric", "security"),
  skill("naming", "convention"),
  skill("legacy-rule", "custom", false),
];

const links = (...names: string[]): AgentSkillLink[] =>
  names.map((name, order) => ({ agent_id: AGENT_ID, skill_id: `id-${name}`, order }));

/** Fake API: GET /skills, GET + POST /agents/ag1/skills. Returns the skill_ids of every POST. */
function mockApi(initialLinks: AgentSkillLink[]) {
  const posted: string[][] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL, init?: RequestInit) => {
      const path = new URL(String(url)).pathname;
      if (path === `/agents/${AGENT_ID}/skills` && init?.method === "POST") {
        const ids = (JSON.parse(String(init.body)) as { skill_ids: string[] }).skill_ids;
        posted.push(ids);
        return jsonResponse(ids.map((id, order) => ({ agent_id: AGENT_ID, skill_id: id, order })));
      }
      if (path === `/agents/${AGENT_ID}/skills`) return jsonResponse(initialLinks);
      if (path === "/skills") return jsonResponse(SKILLS);
      return jsonResponse({ error: { message: "not found" } }, 404);
    }),
  );
  return posted;
}

const linkedList = () => screen.getAllByRole("list")[0] as HTMLElement;

afterEach(() => vi.unstubAllGlobals());

describe("Agent Editor — Skills tab", () => {
  it("lists linked skills in prompt order and counts the enabled ones", async () => {
    mockApi(links("legacy-rule", "naming"));
    renderWithProviders(<SkillsTab agentId={AGENT_ID} />);

    // legacy-rule is linked but disabled in Skills, so it doesn't count.
    expect(await screen.findByText("1 of 2 enabled")).toBeInTheDocument();
    const rows = within(linkedList()).getAllByRole("listitem");
    expect(rows.map((r) => within(r).getByRole("checkbox").closest("label")?.textContent)).toEqual([
      "legacy-rule",
      "naming",
    ]);
    expect(within(rows[0] as HTMLElement).getByText("disabled")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "security-rubric" })).not.toBeChecked();
  });

  it("ticking an available skill links it at the end of the prompt", async () => {
    const posted = mockApi(links("naming"));
    const user = userEvent.setup();
    renderWithProviders(<SkillsTab agentId={AGENT_ID} />);

    await user.click(await screen.findByRole("checkbox", { name: "security-rubric" }));

    await waitFor(() => expect(posted).toEqual([["id-naming", "id-security-rubric"]]));
    expect(screen.getByRole("checkbox", { name: "security-rubric" })).toBeChecked();
    expect(screen.getByText("2 of 2 enabled")).toBeInTheDocument();
  });

  it("unticking a linked skill unlinks it", async () => {
    const posted = mockApi(links("naming", "security-rubric"));
    const user = userEvent.setup();
    renderWithProviders(<SkillsTab agentId={AGENT_ID} />);

    await user.click(await screen.findByRole("checkbox", { name: "naming" }));

    await waitFor(() => expect(posted).toEqual([["id-security-rubric"]]));
    expect(screen.getByRole("checkbox", { name: "naming" })).not.toBeChecked();
  });

  it("the arrow keys on a handle reorder the skill and keep focus on its handle", async () => {
    const posted = mockApi(links("naming", "security-rubric"));
    const user = userEvent.setup();
    renderWithProviders(<SkillsTab agentId={AGENT_ID} />);

    const handle = await screen.findByRole("button", { name: "Reorder naming" });
    handle.focus();
    await user.keyboard("{ArrowDown}");

    await waitFor(() => expect(posted).toEqual([["id-security-rubric", "id-naming"]]));
    const names = within(linkedList())
      .getAllByRole("checkbox")
      .map((c) => c.closest("label")?.textContent);
    expect(names).toEqual(["security-rubric", "naming"]);
    await waitFor(() => expect(screen.getByRole("button", { name: "Reorder naming" })).toHaveFocus());
  });

  it("filters the available skills by name", async () => {
    mockApi(links());
    const user = userEvent.setup();
    renderWithProviders(<SkillsTab agentId={AGENT_ID} />);

    await user.type(await screen.findByRole("searchbox", { name: "Filter skills" }), "nam");

    expect(screen.getByRole("checkbox", { name: "naming" })).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "security-rubric" })).toBeNull();
  });
});
