import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Agent, CiExport, CiFile, CiTarget } from "@devdigest/shared";
import { RepoProvider } from "@/lib/repo-context";
import { jsonResponse, renderWithProviders } from "@/test/utils";
import { CI_SETUP_DOCS_URL } from "./constants";
import { ExportWizard } from "./ExportWizard";

const AGENT: Agent = {
  id: "ag1",
  name: "Security Reviewer",
  description: "Flags secrets and injection",
  provider: "openai",
  model: "gpt-4.1",
  system_prompt: "You are a security reviewer.",
  output_schema: null,
  strategy: "single-pass",
  ci_fail_on: "critical",
  repo_intel: true,
  enabled: true,
  version: 1,
};

const REPOS = ["acme/payments-api", "acme/billing-worker"].map((fullName, i) => ({
  id: `r${i + 1}`,
  workspace_id: "w1",
  owner: "acme",
  name: fullName.split("/")[1],
  full_name: fullName,
  default_branch: "main",
  clone_path: null,
  last_polled_at: null,
  created_by: null,
}));

const CI_FILE_PATH: Record<CiTarget, string> = {
  gha: ".github/workflows/devdigest-review.yml",
  circle: ".circleci/config.yml",
  jenkins: "Jenkinsfile",
  cli: ".devdigest/run-review.sh",
};

const text = (path: string, kind: CiFile["kind"], contents: string, editable = false): CiFile => ({
  path,
  kind,
  editable,
  size_bytes: contents.length,
  contents,
});

type ExportBody = {
  repo: string;
  target: CiTarget;
  triggers: string[];
  post_as: string;
  action: string;
  ci_file_override?: string | null;
};

/** The server's dry run: every file in Preview order; the CI file is generated from the choices. */
function preview(body: ExportBody): CiExport {
  return {
    installation: null,
    pr_url: null,
    files: [
      text(
        ".devdigest/agents/security-reviewer.yaml",
        "manifest",
        "name: Security Reviewer\nci_fail_on: critical\n",
      ),
      text(".devdigest/skills/sql-injection.md", "skill", "# SQL injection\n"),
      text(".devdigest/memory.jsonl", "memory", '{"id":"m1","scope":"repo"}\n'),
      {
        path: ".devdigest/runner/index.js",
        kind: "runner",
        editable: false,
        size_bytes: 12595,
        contents: null,
      },
      text(
        CI_FILE_PATH[body.target],
        "ci_file",
        `name: DevDigest Review\ntypes: [${body.triggers.join(", ")}]\npost_as: ${body.post_as}\n`,
        true,
      ),
    ],
  };
}

type Api = {
  calls: { method: string; path: string; body: ExportBody }[];
  /** Answer of an open_pr Install; the default opens PR #12. */
  installError?: { status: number; code: string; message: string; details?: unknown };
};

function mockApi(api: Api) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = init?.method ?? "GET";
      if (url.pathname === "/repos") return jsonResponse(REPOS);
      if (url.pathname === "/agents/ag1/export-ci" && method === "POST") {
        const body = JSON.parse(String(init?.body)) as ExportBody;
        api.calls.push({ method, path: url.pathname, body });
        if (body.action === "preview") return jsonResponse(preview(body));
        if (body.action === "zip") {
          return new Response(new Blob(["PK"]), {
            status: 200,
            headers: { "content-type": "application/zip" },
          });
        }
        if (api.installError) {
          const { status, ...error } = api.installError;
          return jsonResponse({ error }, status);
        }
        return jsonResponse({ ...preview(body), pr_url: "https://github.com/acme/payments-api/pull/12" });
      }
      return jsonResponse({ error: { code: "not_found", message: "not found" } }, 404);
    }),
  );
}

const posts = (api: Api, action: string) =>
  api.calls.filter((c) => c.body.action === action).map((c) => c.body);

function renderWizard(onClose = vi.fn()) {
  renderWithProviders(
    <RepoProvider>
      <ExportWizard agent={AGENT} preset={null} onClose={onClose} />
    </RepoProvider>,
  );
  return { onClose, dialog: screen.getByRole("dialog", { name: "Export to CI" }) };
}

/** From Target to the given step with the current choices. */
async function continueTo(user: ReturnType<typeof userEvent.setup>, steps: number) {
  for (let i = 0; i < steps; i++) {
    const next = screen.getByRole("button", { name: "Continue" });
    await waitFor(() => expect(next).toBeEnabled());
    await user.click(next);
  }
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("ExportWizard", () => {
  it("walks Target → Preview → Configure → Install and opens the PR with the edited CI file (CI-AC1…CI-AC5)", async () => {
    const api: Api = { calls: [] };
    mockApi(api);
    const user = userEvent.setup();
    const { dialog, onClose } = renderWizard();

    // Target: subtitle, stepper, four CI systems with GitHub Actions recommended and selected.
    expect(
      within(dialog).getByText("Run Security Reviewer automatically on pull requests"),
    ).toBeInTheDocument();
    for (const step of ["Target", "Preview", "Configure", "Install"]) {
      expect(within(dialog).getByText(step)).toBeInTheDocument();
    }
    const gha = within(dialog).getByRole("radio", { name: /GitHub Actions/ });
    expect(gha).toBeChecked();
    expect(gha.closest("label")).toHaveTextContent("GitHub Actionsrecommended");
    expect(within(dialog).getByRole("radio", { name: /CircleCI.*config\.yml job/ })).not.toBeChecked();
    expect(within(dialog).getByRole("radio", { name: /Jenkins.*Pipeline stage/ })).toBeInTheDocument();
    expect(
      within(dialog).getByRole("radio", { name: /Generic CLI.*devdigest review --pr/ }),
    ).toBeInTheDocument();
    // The repository picker lists the imported repositories, preset to the active one.
    const picker = await within(dialog).findByRole("combobox", { name: "Target repository" });
    expect(picker).toHaveValue("acme/payments-api");
    expect(
      within(picker)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["acme/payments-api", "acme/billing-worker"]);
    expect(within(dialog).queryByRole("button", { name: "Back" })).not.toBeInTheDocument();

    // Preview: FILES TO CREATE with the CI file selected and editable.
    await continueTo(user, 1);
    expect(await within(dialog).findByText("FILES TO CREATE")).toBeInTheDocument();
    expect(posts(api, "preview")[0]).toEqual({
      repo: "acme/payments-api",
      target: "gha",
      triggers: ["opened", "synchronize"],
      post_as: "github_review",
      action: "preview",
    });
    expect(within(dialog).getByRole("button", { name: CI_FILE_PATH.gha })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const editor = within(dialog).getByRole("textbox", { name: `Contents of ${CI_FILE_PATH.gha}` });
    expect(editor).toHaveValue(
      "name: DevDigest Review\ntypes: [opened, synchronize]\npost_as: github_review\n",
    );
    expect(within(dialog).getByText("editable")).toBeInTheDocument();
    // memory.jsonl ships with the repository, and the Preview says so in one line
    expect(
      within(dialog).getByText(
        "memory.jsonl is published with the repository: anyone who can read the repository can read it. Unless the repository is private, global memory learned in other repositories is left out.",
      ),
    ).toBeInTheDocument();

    // Other files show their own content read-only; the runner shows its size only.
    await user.click(within(dialog).getByRole("button", { name: ".devdigest/memory.jsonl" }));
    expect(within(dialog).getByText('{"id":"m1","scope":"repo"}')).toBeInTheDocument();
    expect(within(dialog).getByText("read-only")).toBeInTheDocument();
    expect(within(dialog).queryByRole("textbox")).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: /\.devdigest\/runner\/index\.js/ }));
    expect(
      within(dialog).getByText(
        "Bundled agent-runner file, 12.3 KB. It ships as built; its content is not shown here.",
      ),
    ).toBeInTheDocument();

    // Edit the CI file.
    await user.click(within(dialog).getByRole("button", { name: CI_FILE_PATH.gha }));
    const ciEditor = within(dialog).getByRole("textbox", { name: `Contents of ${CI_FILE_PATH.gha}` });
    await user.clear(ciEditor);
    await user.click(ciEditor);
    await user.paste("name: Edited by hand\n");

    // Configure: trigger chips, posting mode, the required-check callout.
    await continueTo(user, 1);
    expect(within(dialog).getByRole("button", { name: "pull_request:opened" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(within(dialog).getByRole("button", { name: "pull_request:synchronize" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(within(dialog).getByRole("button", { name: "pull_request:reopened" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(within(dialog).getByRole("radio", { name: /GitHub review/ })).toBeChecked();
    expect(
      within(dialog)
        .getByRole("radio", { name: /GitHub review/ })
        .closest("label"),
    ).toHaveTextContent("recommended");
    expect(within(dialog).getByRole("radio", { name: "PR comment" })).not.toBeChecked();
    expect(within(dialog).getByRole("radio", { name: "None (exit code only)" })).not.toBeChecked();
    expect(
      within(dialog).getByText(
        (_, el) =>
          el?.tagName === "P" &&
          el.textContent ===
            "To block merges: set Fail CI on (CI tab) so the run exits non-zero, then add a required status check in the repo’s GitHub branch protection. No GitHub App needed.",
      ),
    ).toBeInTheDocument();

    // Install: the PR card is the default; the docs link opens the runner setup section.
    await continueTo(user, 1);
    expect(within(dialog).getByRole("radio", { name: /Open a PR with these files/ })).toBeChecked();
    expect(
      within(dialog).getByText(
        (_, el) =>
          el?.tagName === "SPAN" &&
          el.textContent ===
            "DevDigest opens a PR in acme/payments-api titled “Add DevDigest CI review” with the 5 generated files.",
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("radio", { name: /Copy files as a zip.*add them manually/ }),
    ).not.toBeChecked();
    expect(within(dialog).getByRole("link", { name: "GitHub Action setup docs →" })).toHaveAttribute(
      "href",
      CI_SETUP_DOCS_URL,
    );

    await user.click(within(dialog).getByRole("button", { name: "Install" }));

    // The PR link and the secret reminder replace the steps; nothing closes on its own.
    expect(await within(dialog).findByText("Pull request opened")).toBeInTheDocument();
    expect(posts(api, "open_pr")).toEqual([
      {
        repo: "acme/payments-api",
        target: "gha",
        triggers: ["opened", "synchronize"],
        post_as: "github_review",
        ci_file_override: "name: Edited by hand\n",
        action: "open_pr",
      },
    ]);
    expect(within(dialog).getByRole("link", { name: "Open the pull request" })).toHaveAttribute(
      "href",
      "https://github.com/acme/payments-api/pull/12",
    );
    expect(
      within(dialog).getByText(
        "Before the first review, add OPENROUTER_API_KEY to the repository’s GitHub Actions secrets.",
      ),
    ).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Done" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("regenerates the CI file when Configure changes, says edits were replaced, and keeps one trigger on (Q15, Q16)", async () => {
    const api: Api = { calls: [] };
    mockApi(api);
    const user = userEvent.setup();
    const { dialog } = renderWizard();
    await within(dialog).findByRole("combobox", { name: "Target repository" });

    await continueTo(user, 1);
    const editor = await within(dialog).findByRole("textbox", { name: `Contents of ${CI_FILE_PATH.gha}` });
    await user.clear(editor);
    await user.click(editor);
    await user.paste("hand edit");
    await continueTo(user, 1);

    await user.click(within(dialog).getByRole("button", { name: "pull_request:reopened" }));
    expect(
      within(dialog).getByText(
        "Your manual edits to the CI file were replaced: it was regenerated from the new settings.",
      ),
    ).toBeInTheDocument();

    // Back on Preview the file is the one generated with the new trigger, not the edit.
    await user.click(within(dialog).getByRole("button", { name: "Back" }));
    expect(
      await within(dialog).findByDisplayValue(/types: \[opened, synchronize, reopened\]/),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(/Your manual edits to the CI file were replaced/)).toBeInTheDocument();

    // The last trigger that is on cannot be turned off.
    await continueTo(user, 1);
    await user.click(within(dialog).getByRole("button", { name: "pull_request:opened" }));
    await user.click(within(dialog).getByRole("button", { name: "pull_request:synchronize" }));
    await user.click(within(dialog).getByRole("button", { name: "pull_request:reopened" }));
    expect(within(dialog).getByRole("button", { name: "pull_request:reopened" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(within(dialog).getByText("At least one trigger is required.")).toBeInTheDocument();
    expect(posts(api, "preview").every((b) => b.triggers.length > 0)).toBe(true);
  });

  it("uses the target's own CI file and replaces the trigger chips with a note for other CI systems (CI-AC37)", async () => {
    mockApi({ calls: [] });
    const user = userEvent.setup();
    const { dialog } = renderWizard();
    await within(dialog).findByRole("combobox", { name: "Target repository" });

    await user.click(within(dialog).getByRole("radio", { name: /CircleCI/ }));
    await continueTo(user, 1);
    expect(await within(dialog).findByRole("button", { name: CI_FILE_PATH.circle })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(
      within(dialog).getByRole("textbox", { name: `Contents of ${CI_FILE_PATH.circle}` }),
    ).toBeInTheDocument();

    await continueTo(user, 1);
    expect(within(dialog).queryByRole("button", { name: /pull_request:/ })).not.toBeInTheDocument();
    expect(
      within(dialog).getByText(
        "CircleCI decides which builds run: enable pull-request builds there. Builds without a pull request skip the review.",
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole("radio", { name: /GitHub review/ })).toBeChecked();
    expect(within(dialog).getByText(/No GitHub App needed\./)).toBeInTheDocument();
  });

  it("keeps the wizard open with the reason when the repo is taken, then installs as a zip (CI-AC6, CI-AC7)", async () => {
    const api: Api = {
      calls: [],
      installError: {
        status: 409,
        code: "ci_repo_taken",
        message: "acme/payments-api already runs the agent",
        details: { agent_id: "ag2", agent_name: "Performance Reviewer", target: "gha" },
      },
    };
    mockApi(api);
    // jsdom has no object URLs; the download itself is the anchor click below.
    const createObjectURL = vi.fn(() => "blob:zip");
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const user = userEvent.setup();
    const { dialog, onClose } = renderWizard();
    await within(dialog).findByRole("combobox", { name: "Target repository" });
    await continueTo(user, 3);

    await user.click(within(dialog).getByRole("button", { name: "Install" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "acme/payments-api already runs the agent “Performance Reviewer” via GitHub Actions. A repository has one DevDigest CI installation: one agent and one target.",
    );
    expect(within(dialog).getByRole("button", { name: "Install" })).toBeEnabled();
    expect(onClose).not.toHaveBeenCalled();

    // A zip needs no GitHub write: it downloads the files and records a Manual installation.
    await user.click(within(dialog).getByRole("radio", { name: /Copy files as a zip/ }));
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Install" }));

    expect(await within(dialog).findByText("Zip downloaded")).toBeInTheDocument();
    expect(posts(api, "zip")).toHaveLength(1);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect((click.mock.contexts[0] as HTMLAnchorElement).download).toBe("devdigest-ci-security-reviewer.zip");
    expect(
      within(dialog).getByText(
        "Add the files to acme/payments-api at the same paths and commit them. The installation is recorded as Manual.",
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        "Before the first review, add OPENROUTER_API_KEY to the repository’s GitHub Actions secrets.",
      ),
    ).toBeInTheDocument();
  });
});
