import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type {
  BlastRadiusResponse,
  BriefInput,
  PrBriefRecord,
  PrBriefState,
  PrIntentState,
  ReviewRecord,
  RunSummary,
} from "@devdigest/shared";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { PrBriefSection } from "./PrBriefSection";

afterEach(() => vi.unstubAllGlobals());

const OLD_SHA = "aaaaaaa1111111111111111111111111111111aa";
const NEW_SHA = "bbbbbbb2222222222222222222222222222222bb";

const record = (over: Partial<PrBriefRecord> = {}): PrBriefRecord => ({
  summary: "Adds rate limiting to the public API.",
  intent: { intent: "Rate limit", in_scope: [], out_of_scope: [] },
  blast: { changed_symbols: [], downstream: [], summary: "" },
  risks: { risks: [] },
  history: { history: [] },
  review_focus: [],
  head_sha: OLD_SHA,
  generated_at: "2026-12-06T10:00:00.000Z",
  provider: "openai",
  model: "gpt-test",
  inputs: [],
  ...over,
});

const state = (rec: PrBriefRecord | null, over: Partial<PrBriefState> = {}): PrBriefState => ({
  pr_id: "pr-1",
  current_head_sha: rec?.head_sha ?? OLD_SHA,
  stale: false,
  record: rec,
  ...over,
});

const intentState: PrIntentState = {
  pr_id: "pr-1",
  current_head_sha: OLD_SHA,
  stale: false,
  record: null,
};

const blast: BlastRadiusResponse = {
  changed_symbols: [],
  downstream: [],
  summary: "",
  counts: { symbols: 0, callers: 0, endpoints: 0, crons: 0 },
  degraded: false,
  reason: null,
  indexed_sha: null,
};

const review = (over: Partial<ReviewRecord> = {}): ReviewRecord => ({
  id: "rev-1",
  pr_id: "pr-1",
  agent_id: "a1",
  run_id: "run-1",
  agent_name: "Security Reviewer",
  kind: "review",
  verdict: "approve",
  summary: "Looks fine.",
  score: 90,
  model: "gpt-test",
  created_at: "2026-12-06T09:00:00.000Z",
  findings: [],
  ...over,
});

const runSummary = (over: Partial<RunSummary> = {}): RunSummary => ({
  run_id: "run-1",
  agent_id: "a1",
  agent_name: "Security Reviewer",
  provider: "openai",
  model: "gpt-test",
  status: "done",
  error: null,
  duration_ms: 1000,
  tokens_in: 8200,
  tokens_out: 1300,
  cost_usd: 0.014,
  findings_count: 0,
  grounding: null,
  ran_at: null,
  score: 90,
  blockers: 0,
  multi_run_id: null,
  ...over,
});

interface Server {
  brief: PrBriefState;
  /** Response of POST /pulls/:id/brief; a function so a test can fail it or hold it open. */
  post: () => Promise<Response> | Response;
  reviews: ReviewRecord[];
  runs: RunSummary[];
  posts: number;
}

function stub(init: Partial<Server> = {}): Server {
  const server: Server = {
    brief: state(null),
    post: () => jsonResponse(server.brief),
    reviews: [],
    runs: [],
    posts: 0,
    ...init,
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/brief")) {
        if (init?.method === "POST") {
          server.posts += 1;
          return server.post();
        }
        return jsonResponse(server.brief);
      }
      if (url.endsWith("/intent")) return jsonResponse(intentState);
      if (url.endsWith("/blast")) return jsonResponse(blast);
      if (url.endsWith("/history")) return jsonResponse({ history: [], degraded: false });
      if (url.endsWith("/reviews")) return jsonResponse(server.reviews);
      if (url.endsWith("/runs")) return jsonResponse(server.runs);
      return jsonResponse({ error: { code: "not_found", message: url } }, 404);
    }),
  );
  return server;
}

const renderSection = (onPrRefresh = vi.fn()) =>
  renderWithProviders(
    <PrBriefSection prId="pr-1" repoId="repo-1" repoFullName="o/r" onPrRefresh={onPrRefresh} />,
  );

describe("PrBriefSection", () => {
  it("no stored brief shows Generate brief next to Intent and Blast radius", async () => {
    stub();
    renderSection();

    expect(await screen.findByRole("button", { name: "Generate brief" })).toBeInTheDocument();
    expect(await screen.findByText("No intent derived yet")).toBeInTheDocument();
    expect((await screen.findAllByText(/symbols/)).length).toBeGreaterThan(0);
  });

  it("generate shows the summary and the lists without a reload; no-intent and no-blast cases show the missing-data line", async () => {
    const user = userEvent.setup();
    const generated = state(
      record({
        intent: null,
        blast: null,
        risks: { risks: [{ kind: "auth", title: "Auth touched", explanation: "x", severity: "high", file_refs: [] }] },
        review_focus: [{ file: "src/a.ts", line: 3, reason: "check" }],
      }),
    );
    const server = stub({ post: () => jsonResponse(generated) });
    const onPrRefresh = vi.fn();
    renderSection(onPrRefresh);

    await user.click(await screen.findByRole("button", { name: "Generate brief" }));

    expect(await screen.findByText("Adds rate limiting to the public API.")).toBeInTheDocument();
    expect(server.posts).toBe(1);
    expect(screen.getByText("No intent was available when this brief was generated.")).toBeInTheDocument();
    expect(screen.getByText("No blast radius was available when this brief was generated.")).toBeInTheDocument();
    expect(screen.getByText("Auth touched")).toBeInTheDocument();
    expect(screen.getByText("src/a.ts:3")).toBeInTheDocument();
    expect(screen.getByText("— check")).toBeInTheDocument();
    expect(onPrRefresh).toHaveBeenCalledTimes(1);
  });

  it("refresh replaces the shown brief", async () => {
    const user = userEvent.setup();
    const server = stub({ brief: state(record()) });
    server.post = () => jsonResponse(state(record({ summary: "Second summary." })));
    renderSection();

    expect(await screen.findByText("Adds rate limiting to the public API.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Refresh the PR brief/ }));

    expect(await screen.findByText("Second summary.")).toBeInTheDocument();
    expect(screen.queryByText("Adds rate limiting to the public API.")).not.toBeInTheDocument();
  });

  it("stale state shows both short SHAs", async () => {
    stub({ brief: state(record(), { stale: true, current_head_sha: NEW_SHA }) });
    renderSection();

    expect(await screen.findByText(/aaaaaaa/)).toHaveTextContent(/bbbbbbb/);
  });

  it("data note names the input and reason", async () => {
    const inputs: BriefInput[] = [
      { kind: "intent", status: "used", detail: null },
      { kind: "blast", status: "degraded", detail: "index failed" },
    ];
    stub({ brief: state(record({ inputs })) });
    renderSection();

    const note = await screen.findByRole("note");
    expect(within(note).getByText("Blast radius: degraded — index failed")).toBeInTheDocument();
    expect(within(note).queryByText(/Intent/)).not.toBeInTheDocument();
  });

  it("failed generation shows the server message, Retry, the Settings link for config_error, and keeps the previous brief", async () => {
    const user = userEvent.setup();
    const server = stub({ brief: state(record()) });
    server.post = () =>
      jsonResponse({ error: { code: "config_error", message: "No API key for openrouter" } }, 500);
    renderSection();

    await user.click(await screen.findByRole("button", { name: /Refresh the PR brief/ }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("No API key for openrouter");
    expect(within(alert).getByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(within(alert).getByRole("link", { name: "Open model settings" })).toHaveAttribute(
      "href",
      "/settings/models",
    );
    expect(screen.getByText("Adds rate limiting to the public API.")).toBeInTheDocument();
    expect(server.posts).toBe(1);
  });

  it("controls are disabled while generating, also after remount", async () => {
    const user = userEvent.setup();
    let release: (r: Response) => void = () => {};
    const server = stub({ brief: state(record()) });
    server.post = () => new Promise<Response>((resolve) => (release = resolve));
    const first = renderSection();

    await user.click(await screen.findByRole("button", { name: /Refresh the PR brief/ }));
    await waitFor(() => expect(screen.getByRole("button", { name: /Refresh the PR brief/ })).toBeDisabled());

    // A second mount in the same app (tab switch) still sees the pending generation.
    first.unmount();
    renderWithProviders(
      <PrBriefSection prId="pr-1" repoId="repo-1" repoFullName="o/r" onPrRefresh={vi.fn()} />,
      { queryClient: first.queryClient },
    );
    await waitFor(() => expect(screen.getByRole("button", { name: /Refresh the PR brief/ })).toBeDisabled());

    release(jsonResponse(state(record({ summary: "Done." }))));
    expect(await screen.findByText("Done.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Refresh the PR brief/ })).toBeEnabled();
  });

  it("skeleton while generating, aria-busy", async () => {
    const user = userEvent.setup();
    const server = stub({ brief: state(record()) });
    server.post = () => new Promise<Response>(() => {});
    renderSection();

    const section = await screen.findByRole("region", { name: "PR Brief" });
    expect(section).toHaveAttribute("aria-busy", "false");
    await user.click(screen.getByRole("button", { name: /Refresh the PR brief/ }));

    await waitFor(() => expect(section).toHaveAttribute("aria-busy", "true"));
    expect(screen.queryByText("Adds rate limiting to the public API.")).not.toBeInTheDocument();
  });

  it("banner shows the latest completed review with cost and tokens when known", async () => {
    stub({
      brief: state(record()),
      reviews: [
        review({ id: "old", run_id: "run-old", verdict: "approve", created_at: "2026-12-06T08:00:00.000Z" }),
        review({
          id: "new",
          run_id: "run-new",
          verdict: "request_changes",
          summary: "Secret committed.",
          created_at: "2026-12-06T09:30:00.000Z",
        }),
      ],
      runs: [
        runSummary({ run_id: "run-old", cost_usd: 0.5, tokens_in: 1, tokens_out: 1 }),
        runSummary({ run_id: "run-new" }),
      ],
    });
    renderSection();

    expect(await screen.findByText("Request changes")).toBeInTheDocument();
    expect(screen.getByText("Secret committed.")).toBeInTheDocument();
    expect(screen.getByText(/^\$0\.014\d* 8\.2K→1\.3K$/)).toBeInTheDocument();
    expect(screen.queryByText("Approve")).not.toBeInTheDocument();
  });
});
