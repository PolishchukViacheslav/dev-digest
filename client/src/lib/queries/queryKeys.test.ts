import { describe, it, expect, expectTypeOf } from "vitest";
import { type MutationOptions, type QueryClient, skipToken } from "@tanstack/react-query";
import type { Agent, Provider, ReviewRecord, SecretsStatus, Settings } from "@devdigest/shared";
import { mockApi } from "@/test/mockApi";
import { createTestQueryClient } from "@/test/utils";
import { agentMutations } from "./agentMutations";
import { agentQueries } from "./agentQueries";
import { commentQueries } from "./commentQueries";
import { contextQueries } from "./contextQueries";
import { conventionQueries } from "./conventionQueries";
import { intentQueries } from "./intentQueries";
import { providerQueries } from "./providerQueries";
import { pullQueries } from "./pullQueries";
import { repoIntelQueries } from "./repoIntelQueries";
import { repoMutations } from "./repoMutations";
import { repoQueries } from "./repoQueries";
import { reviewQueries } from "./reviewQueries";
import { runQueries } from "./runQueries";
import { settingsMutations } from "./settingsMutations";
import { settingsQueries } from "./settingsQueries";
import { skillQueries } from "./skillQueries";
import { smartDiffQueries } from "./smartDiffQueries";

const startsWith = (key: readonly unknown[], prefix: readonly unknown[]) =>
  prefix.every((part, i) => key[i] === part);

describe("query keys", () => {
  it("every query sits under its entity's root, so `all()` invalidates all of them", () => {
    const leaves: [readonly unknown[], readonly unknown[]][] = [
      [settingsQueries.detail().queryKey, settingsQueries.all()],
      [settingsQueries.secretsStatus().queryKey, settingsQueries.all()],
      [providerQueries.models("openai").queryKey, providerQueries.all()],
      [repoQueries.list().queryKey, repoQueries.all()],
      [pullQueries.list("repo-1").queryKey, pullQueries.all()],
      [pullQueries.detail("pr-1").queryKey, pullQueries.all()],
      [agentQueries.list().queryKey, agentQueries.all()],
      [agentQueries.detail("a1").queryKey, agentQueries.all()],
      [runQueries.byPr("pr-1").queryKey, runQueries.all()],
      [runQueries.activeByPr("pr-1").queryKey, runQueries.all()],
      [runQueries.trace("run-1").queryKey, runQueries.all()],
      [reviewQueries.byPr("pr-1").queryKey, reviewQueries.all()],
      [commentQueries.byPr("pr-1").queryKey, commentQueries.all()],
      [contextQueries.files("repo-1").queryKey, contextQueries.all()],
      [repoIntelQueries.state("repo-1").queryKey, repoIntelQueries.all()],
    ];
    for (const [key, root] of leaves) expect(startsWith(key, root), String(key)).toBe(true);
  });

  it("entity roots don't overlap (a prefix of one never matches another)", () => {
    const roots = [
      settingsQueries.all(),
      providerQueries.all(),
      repoQueries.all(),
      pullQueries.all(),
      agentQueries.all(),
      runQueries.all(),
      reviewQueries.all(),
      commentQueries.all(),
      contextQueries.all(),
      repoIntelQueries.all(),
      skillQueries.all(),
      conventionQueries.all(),
      intentQueries.all(),
      smartDiffQueries.all(),
    ].map((root) => root.join("/"));
    expect(new Set(roots).size).toBe(roots.length);
  });

  it("a PR's run history and active runs share one prefix; a run's trace is not under it", () => {
    const prRuns = runQueries.byPrAll("pr-1");
    expect(startsWith(runQueries.byPr("pr-1").queryKey, prRuns)).toBe(true);
    expect(startsWith(runQueries.activeByPr("pr-1").queryKey, prRuns)).toBe(true);
    expect(startsWith(runQueries.byPr("pr-2").queryKey, prRuns)).toBe(false);
    expect(startsWith(runQueries.trace("run-1").queryKey, prRuns)).toBe(false);
  });

  it("an agent's detail is not under the agent list, and every provider's models share a prefix", () => {
    expect(startsWith(agentQueries.detail("a1").queryKey, agentQueries.lists())).toBe(false);
    expect(startsWith(providerQueries.models("openai").queryKey, providerQueries.modelLists())).toBe(true);
    expect(startsWith(providerQueries.models("anthropic").queryKey, providerQueries.modelLists())).toBe(true);
  });

  it("keys carry the data type, so cache reads and writes are typed", () => {
    const qc = createTestQueryClient();
    expectTypeOf(qc.getQueryData(agentQueries.detail("a1").queryKey)).toEqualTypeOf<Agent | undefined>();
    expectTypeOf(qc.getQueryData(reviewQueries.byPr("pr-1").queryKey)).toEqualTypeOf<
      ReviewRecord[] | undefined
    >();
  });

  it("a query keyed by a missing id stays idle instead of requesting `/…/null`", () => {
    expect(pullQueries.list(null).queryFn).toBe(skipToken);
    expect(pullQueries.detail(null).queryFn).toBe(skipToken);
    expect(runQueries.trace(null).queryFn).toBe(skipToken);
    expect(reviewQueries.byPr(null).queryFn).toBe(skipToken);
    expect(providerQueries.models(null).queryFn).toBe(skipToken);
  });
});

describe("ids in API paths are encoded (SEC-04)", () => {
  const ID = "../settings/secrets-status?";
  const ENC = encodeURIComponent(ID);
  const cases: [string, (qc: QueryClient) => Promise<unknown>][] = [
    [`/repos/${ENC}/pulls`, (qc) => qc.fetchQuery(pullQueries.list(ID))],
    [`/pulls/${ENC}`, (qc) => qc.fetchQuery(pullQueries.detail(ID))],
    [`/agents/${ENC}`, (qc) => qc.fetchQuery(agentQueries.detail(ID))],
    [`/providers/${ENC}/models`, (qc) => qc.fetchQuery(providerQueries.models(ID as Provider))],
    [`/pulls/${ENC}/runs`, (qc) => qc.fetchQuery(runQueries.byPr(ID))],
    [`/pulls/${ENC}/runs/active`, (qc) => qc.fetchQuery(runQueries.activeByPr(ID))],
    [`/runs/${ENC}/trace`, (qc) => qc.fetchQuery(runQueries.trace(ID))],
    [`/pulls/${ENC}/reviews`, (qc) => qc.fetchQuery(reviewQueries.byPr(ID))],
    [`/pulls/${ENC}/comments`, (qc) => qc.fetchQuery(commentQueries.byPr(ID))],
    [`/repos/${ENC}/context`, (qc) => qc.fetchQuery(contextQueries.files(ID))],
    [`/repos/${ENC}/index-state`, (qc) => qc.fetchQuery(repoIntelQueries.state(ID))],
    [`/skills/${ENC}`, (qc) => qc.fetchQuery(skillQueries.detail(ID))],
    [`/agents/${ENC}/skills`, (qc) => qc.fetchQuery(skillQueries.agentLinks(ID))],
    [`/repos/${ENC}/conventions`, (qc) => qc.fetchQuery(conventionQueries.list(ID))],
    [`/pulls/${ENC}/intent`, (qc) => qc.fetchQuery(intentQueries.detail(ID))],
    [`/pulls/${ENC}/smart-diff`, (qc) => qc.fetchQuery(smartDiffQueries.detail(ID))],
  ];

  it.each(cases)("GET %s", async (path, fetchIt) => {
    const calls = mockApi({ [`GET ${path}`]: [] });
    await fetchIt(createTestQueryClient());
    expect(calls.map((c) => c.path)).toEqual([path]);
  });
});

/** Runs a mutation factory's options the way useMutation would, with its cache callbacks. */
function execute<TData, TVars, TOnMutate>(
  qc: QueryClient,
  options: MutationOptions<TData, Error, TVars, TOnMutate>,
  vars: TVars,
) {
  return qc.getMutationCache().build(qc, options).execute(vars);
}

const invalidated = (qc: QueryClient, queryKey: readonly unknown[]) =>
  qc.getQueryState(queryKey)?.isInvalidated;

describe("mutation cache rules", () => {
  const SETTINGS: Settings = {
    polling_interval_min: 5,
    theme: "dark",
    density: "regular",
    sync_to_folder: true,
    automatic_reviews: false,
    feature_models: {},
  };
  const NO_KEYS: SecretsStatus = { openai: false, anthropic: false, openrouter: false, github: false };
  const AGENT: Agent = {
    id: "a1",
    name: "Security",
    description: "",
    provider: "openai",
    model: "gpt-4.1",
    system_prompt: "",
    output_schema: null,
    strategy: "single-pass",
    ci_fail_on: "critical",
    repo_intel: true,
    enabled: true,
    version: 1,
  };

  it("saving an agent writes its detail from the response and refetches only the list", async () => {
    mockApi({ "PUT /agents/a1": { ...AGENT, name: "Secrets", version: 2 } });
    const qc = createTestQueryClient();
    const detail = agentQueries.detail("a1").queryKey;
    qc.setQueryData(detail, AGENT);
    qc.setQueryData(agentQueries.list().queryKey, [AGENT]);

    await execute(qc, agentMutations.update(), { agentId: "a1", patch: { name: "Secrets" } });

    expect(qc.getQueryData(detail)).toMatchObject({ name: "Secrets", version: 2 });
    expect(invalidated(qc, detail)).toBe(false);
    expect(invalidated(qc, agentQueries.list().queryKey)).toBe(true);
  });

  it("deleting an agent drops its detail and refetches the list", async () => {
    mockApi({ "DELETE /agents/a1": { ok: true } });
    const qc = createTestQueryClient();
    qc.setQueryData(agentQueries.detail("a1").queryKey, AGENT);
    qc.setQueryData(agentQueries.list().queryKey, [AGENT]);

    await execute(qc, agentMutations.remove(), { agentId: "a1" });

    expect(qc.getQueryState(agentQueries.detail("a1").queryKey)).toBeUndefined();
    expect(invalidated(qc, agentQueries.list().queryKey)).toBe(true);
  });

  it("re-syncing a repo refetches the repo list and that repo's PRs, not another repo's", async () => {
    mockApi({ "POST /repos/repo-1/refresh": {} });
    const qc = createTestQueryClient();
    for (const key of [
      repoQueries.list().queryKey,
      pullQueries.list("repo-1").queryKey,
      pullQueries.list("repo-2").queryKey,
    ]) {
      qc.setQueryData(key, []);
    }

    await execute(qc, repoMutations.refresh(), { repoId: "repo-1" });

    expect(invalidated(qc, repoQueries.list().queryKey)).toBe(true);
    expect(invalidated(qc, pullQueries.list("repo-1").queryKey)).toBe(true);
    expect(invalidated(qc, pullQueries.list("repo-2").queryKey)).toBe(false);
  });

  it("a key that passes the connection test refetches every provider's models and the key status", async () => {
    mockApi({ "POST /settings/test-connection": { provider: "openai", ok: true, message: "OK" } });
    const qc = createTestQueryClient();
    qc.setQueryData(providerQueries.models("openai").queryKey, []);
    qc.setQueryData(providerQueries.models("openrouter").queryKey, []);
    qc.setQueryData(settingsQueries.secretsStatus().queryKey, NO_KEYS);
    qc.setQueryData(settingsQueries.detail().queryKey, SETTINGS);
    const keys = [
      providerQueries.models("openai").queryKey,
      providerQueries.models("openrouter").queryKey,
      settingsQueries.secretsStatus().queryKey,
    ];

    await execute(qc, settingsMutations.testConnection(), { provider: "openai", key: "sk-new" });

    for (const key of keys) expect(invalidated(qc, key), String(key)).toBe(true);
    expect(invalidated(qc, settingsQueries.detail().queryKey)).toBe(false);
  });

  it("a key that fails the connection test changes nothing in the cache", async () => {
    mockApi({ "POST /settings/test-connection": { provider: "openai", ok: false, message: "401" } });
    const qc = createTestQueryClient();
    qc.setQueryData(settingsQueries.secretsStatus().queryKey, NO_KEYS);

    await execute(qc, settingsMutations.testConnection(), { provider: "openai", key: "sk-typo" });

    expect(invalidated(qc, settingsQueries.secretsStatus().queryKey)).toBe(false);
  });
});
