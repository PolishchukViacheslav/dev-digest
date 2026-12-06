import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { BlastRadiusResponse } from "@devdigest/shared";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { BlastRadiusCard } from "./BlastRadiusCard";

afterEach(() => vi.unstubAllGlobals());

const SHA = "92268dc0000000000000000000000000000000aa";

const blast = (over: Partial<BlastRadiusResponse> = {}): BlastRadiusResponse => ({
  changed_symbols: [
    { name: "parseRepoUrl", file: "server/src/modules/repos/helpers.ts", kind: "function" },
    { name: "toRepoDto", file: "server/src/modules/repos/helpers.ts", kind: "function" },
    { name: "isValidRepoRef", file: "server/src/modules/repos/helpers.ts", kind: "function" },
  ],
  downstream: [
    {
      symbol: "parseRepoUrl",
      file: "server/src/modules/repos/helpers.ts",
      rank: 3,
      callers: [{ name: "add", file: "server/src/modules/repos/service.ts", line: 92, rank: 3, endpoints: [], crons: [] }],
      endpoints_affected: ["GET /repos", "POST /repos"],
      crons_affected: [],
    },
    {
      symbol: "toRepoDto",
      file: "server/src/modules/repos/helpers.ts",
      rank: 1,
      callers: [
        { name: "refresh", file: "server/src/modules/repos/service.ts", line: 122, rank: 1, endpoints: [], crons: [] },
        { name: "t", file: "server/test/repos-url.test.ts", line: 5, rank: 0, endpoints: [], crons: [] },
      ],
      endpoints_affected: [],
      crons_affected: [],
    },
  ],
  summary: "3 changed symbols · 3 callers · 2 endpoints · 0 crons",
  counts: { symbols: 3, callers: 3, endpoints: 2, crons: 0 },
  degraded: false,
  reason: null,
  indexed_sha: SHA,
  ...over,
});

function stubBlast(respond: () => Response) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => respond()),
  );
}

const renderCard = () =>
  renderWithProviders(<BlastRadiusCard prId="pr-1" repoId="repo-1" repoFullName="o/r" />);

describe("BlastRadiusCard", () => {
  it("shows the summary, symbols in server order, caller links to the indexed commit and endpoint chips", async () => {
    stubBlast(() => jsonResponse(blast()));
    renderCard();

    expect(await screen.findByText("parseRepoUrl()")).toBeInTheDocument();
    expect(screen.getByText("symbols")).toBeInTheDocument();
    expect(screen.getByText("callers")).toBeInTheDocument();
    expect(screen.getByText("endpoints")).toBeInTheDocument();

    const names = screen.getAllByText(/^(parseRepoUrl|toRepoDto)\(\)$/).map((el) => el.textContent);
    expect(names).toEqual(["parseRepoUrl()", "toRepoDto()"]);

    const link = screen.getByRole("link", { name: "server/src/modules/repos/service.ts:92" });
    expect(link).toHaveAttribute(
      "href",
      `https://github.com/o/r/blob/${SHA}/server/src/modules/repos/service.ts#L92`,
    );
    expect(screen.getByText("add")).toBeInTheDocument();
    expect(screen.getByText("GET /repos")).toBeInTheDocument();
    expect(screen.getByText("POST /repos")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows the no-callers message and a degraded badge with its reason; callers without a sha are plain text", async () => {
    stubBlast(() => jsonResponse(blast({ degraded: true, reason: "index_partial", indexed_sha: null })));
    renderCard();

    expect(
      await screen.findByText(/Index incomplete · only part of the repo was indexed/),
    ).toBeInTheDocument();
    expect(screen.getByText("No callers found for: isValidRepoRef")).toBeInTheDocument();
    expect(screen.getByText("server/src/modules/repos/service.ts:92")).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("explains an empty map for symbols without callers and for a PR without symbols", async () => {
    stubBlast(() =>
      jsonResponse(blast({ downstream: [], counts: { symbols: 3, callers: 0, endpoints: 0, crons: 0 } })),
    );
    const first = renderCard();
    expect(await screen.findByText("3 changed symbols, no downstream callers found.")).toBeInTheDocument();
    first.unmount();

    stubBlast(() =>
      jsonResponse(
        blast({
          changed_symbols: [],
          downstream: [],
          counts: { symbols: 0, callers: 0, endpoints: 0, crons: 0 },
        }),
      ),
    );
    renderCard();
    expect(await screen.findByText("No changed symbols were found in this PR.")).toBeInTheDocument();
  });

  it("shows an alert with retry when the request fails", async () => {
    const user = userEvent.setup();
    let fail = true;
    stubBlast(() => (fail ? jsonResponse({ error: "boom" }, 500) : jsonResponse(blast())));
    renderCard();

    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("Could not load the blast radius.")).toBeInTheDocument();

    fail = false;
    await user.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("parseRepoUrl()")).toBeInTheDocument();
  });

  it("opens the first three rows, collapses the rest until clicked, and lists crons under their own label", async () => {
    const user = userEvent.setup();
    const entry = (symbol: string, over: Partial<BlastRadiusResponse["downstream"][number]> = {}) => ({
      symbol,
      file: "src/h.ts",
      rank: 1,
      callers: [{ name: `use${symbol}`, file: `src/${symbol}.ts`, line: 1, rank: 1, endpoints: [], crons: [] }],
      endpoints_affected: [],
      crons_affected: [],
      ...over,
    });
    const downstream = [
      entry("s1", { endpoints_affected: ["GET /a"], crons_affected: ["nightly sync"] }),
      entry("s2"),
      entry("s3"),
      entry("s4"),
    ];
    stubBlast(() =>
      jsonResponse(blast({ downstream, counts: { symbols: 4, callers: 4, endpoints: 1, crons: 1 } })),
    );
    renderCard();

    const toggle4 = await screen.findByRole("button", { name: "Callers of s4" });
    expect(screen.getByRole("button", { name: "Callers of s1" })).toHaveAttribute("aria-expanded", "true");
    expect(toggle4).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("uses4")).not.toBeInTheDocument();

    await user.click(toggle4);
    expect(toggle4).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("uses4")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Callers of s2" }));
    expect(screen.queryByText("uses2")).not.toBeInTheDocument();

    const crons = screen.getByRole("group", { name: "Cron jobs" });
    expect(within(crons).getByText("nightly sync")).toBeInTheDocument();
    const endpoints = screen.getByRole("group", { name: "Endpoints" });
    expect(within(endpoints).getByText("GET /a")).toBeInTheDocument();
    expect(within(endpoints).queryByText("nightly sync")).not.toBeInTheDocument();
  });

  it("resyncs a degraded index once and shows the started note", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith("/resync") && init?.method === "POST")
        return jsonResponse({ status: "queued" }, 202);
      return jsonResponse(blast({ degraded: true, reason: "no_data", indexed_sha: null }));
    });
    vi.stubGlobal("fetch", fetchMock);
    renderCard();

    await user.click(await screen.findByRole("button", { name: "Resync" }));
    expect(await screen.findByText(/Resync started/)).toBeInTheDocument();
    const posts = fetchMock.mock.calls.filter(
      ([url, init]) => String(url).endsWith("/repos/repo-1/resync") && init?.method === "POST",
    );
    expect(posts).toHaveLength(1);
  });
});
