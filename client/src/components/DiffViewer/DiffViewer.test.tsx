import { describe, it, expect, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FindingRecord, PrFile, Severity } from "@devdigest/shared";
import type { DiffCommentApi } from "./comments";
import type { DiffFindingsApi } from "./findings";
import { renderWithProviders } from "@/test/utils";
import { DiffViewer } from "./DiffViewer";

const file = (path: string, line: string): PrFile => ({
  path,
  additions: 1,
  deletions: 0,
  patch: `@@ -1,1 +1,2 @@\n ${path} context\n+${line}`,
});

describe("DiffViewer", () => {
  it("a collapsed file stays collapsed when the file list changes order", async () => {
    const user = userEvent.setup();
    const a = file("src/a.ts", "const a = 1;");
    const b = file("src/b.ts", "const b = 2;");
    const { rerender } = renderWithProviders(<DiffViewer files={[a, b]} />);

    await user.click(screen.getByText("src/b.ts"));
    expect(screen.queryByText("const b = 2;")).toBeNull();

    // A refetch brings a new file first.
    rerender(<DiffViewer files={[file("src/c.ts", "const c = 3;"), a, b]} />);

    expect(screen.queryByText("const b = 2;")).toBeNull();
    expect(screen.getByText("const a = 1;")).toBeInTheDocument();
    expect(screen.getByText("const c = 3;")).toBeInTheDocument();
  });
});

describe("DiffViewer — keyboard", () => {
  it("a file header is a button that collapses and expands the file", async () => {
    const user = userEvent.setup();
    renderWithProviders(<DiffViewer files={[file("src/a.ts", "const a = 1;")]} />);
    const header = screen.getByRole("button", { name: /src\/a\.ts/, expanded: true });

    header.focus();
    await user.keyboard("{Enter}");
    expect(header).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("const a = 1;")).toBeNull();

    await user.keyboard(" ");
    expect(screen.getByText("const a = 1;")).toBeInTheDocument();
  });

  it("the add-comment button is reachable by Tab, opens a focused composer, and Escape returns to it", async () => {
    const user = userEvent.setup();
    const commenting: DiffCommentApi = {
      comments: [],
      canComment: true,
      showComments: true,
      posting: false,
      onSubmit: vi.fn(async () => ({})),
    };
    renderWithProviders(<DiffViewer files={[file("src/a.ts", "const a = 1;")]} commenting={commenting} />);

    await user.tab(); // file header
    await user.tab(); // "+" on the first line
    const add = screen.getAllByRole("button", { name: "Add a comment on this line" })[0] as HTMLElement;
    expect(add).toHaveFocus();

    await user.keyboard("{Enter}");
    expect(screen.getByRole("textbox")).toHaveFocus();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getAllByRole("button", { name: "Add a comment on this line" })[0]).toHaveFocus();
  });
});

describe("DiffViewer — add-comment buttons are one Tab stop per file (roving focus)", () => {
  // Line 10 (context), old 11 (removed), new 11 and 12 (added), line 12/13 (context).
  const patch = "@@ -10,3 +10,4 @@\n ten\n-old eleven\n+new eleven\n+new twelve\n thirteen";
  const files: PrFile[] = [
    { path: "src/a.ts", additions: 2, deletions: 1, patch },
    { path: "src/b.ts", additions: 1, deletions: 0, patch: "@@ -1,1 +1,2 @@\n b one\n+b two" },
  ];
  const addButtons = () => screen.getAllByRole("button", { name: "Add a comment on this line" });

  it("Tab enters a file's buttons once, arrows move between them, and Tab comes back to the last one", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn(async () => ({}));
    const commenting: DiffCommentApi = {
      comments: [],
      canComment: true,
      showComments: true,
      posting: false,
      onSubmit,
    };
    renderWithProviders(<DiffViewer files={files} commenting={commenting} />);
    const [ten, oldEleven, newEleven, newTwelve, thirteen, bOne] = addButtons();

    await user.tab(); // src/a.ts header
    await user.tab();
    expect(ten).toHaveFocus();
    await user.tab(); // past the other lines of src/a.ts
    expect(screen.getByRole("button", { name: /src\/b\.ts/ })).toHaveFocus();
    await user.tab();
    expect(bOne).toHaveFocus();

    await user.tab({ shift: true });
    await user.tab({ shift: true });
    expect(ten).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(oldEleven).toHaveFocus();
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(newTwelve).toHaveFocus();
    await user.keyboard("{End}");
    expect(thirteen).toHaveFocus();
    await user.keyboard("{ArrowDown}"); // stays in this file
    expect(thirteen).toHaveFocus();
    await user.keyboard("{Home}{ArrowDown}{ArrowDown}");
    expect(newEleven).toHaveFocus();

    // Leaving and coming back lands on the last button used, not the first.
    await user.tab({ shift: true });
    expect(screen.getByRole("button", { name: /src\/a\.ts/ })).toHaveFocus();
    await user.tab();
    expect(newEleven).toHaveFocus();
    expect(addButtons().filter((b) => b.tabIndex === 0)).toEqual([newEleven, bOne]);

    // Enter opens the composer on that line.
    await user.keyboard("{Enter}");
    await user.keyboard("Typo here{Control>}{Enter}{/Control}");
    expect(onSubmit).toHaveBeenCalledWith({ path: "src/a.ts", line: 11, side: "RIGHT", body: "Typo here" });
    expect(addButtons()[2]).toHaveFocus();
  });

  it("without comment rights there are no add-comment buttons", () => {
    const commenting: DiffCommentApi = {
      comments: [],
      canComment: false,
      showComments: true,
      posting: false,
      onSubmit: vi.fn(),
    };
    renderWithProviders(<DiffViewer files={files} commenting={commenting} />);
    expect(screen.queryByRole("button", { name: "Add a comment on this line" })).toBeNull();
  });
});

describe("DiffViewer — finding line marks", () => {
  const finding = (id: string, severity: Severity, start_line: number): FindingRecord => ({
    id,
    severity,
    category: "bug",
    title: `${severity} finding`,
    file: "src/a.ts",
    start_line,
    end_line: start_line,
    rationale: "why",
    confidence: 0.9,
    review_id: "r1",
    accepted_at: null,
    dismissed_at: null,
  });
  const labels: Record<Severity, string> = {
    CRITICAL: "blocker",
    WARNING: "warning",
    SUGGESTION: "suggestion",
  };
  const api = (findings: FindingRecord[], show = true): DiffFindingsApi => ({
    byFile: new Map([["src/a.ts", findings]]),
    show,
    render: (f) => <div>card: {f.title}</div>,
    severityLabel: (sev) => labels[sev],
  });
  // Line 1 = context, line 2 = the added line.
  const rowOf = (text: string) => screen.getByText(text).parentElement as HTMLElement;

  it("a cited line gets a severity stripe and the worst severity's label; other lines stay plain", () => {
    renderWithProviders(
      <DiffViewer
        files={[file("src/a.ts", "const a = 1;")]}
        findings={api([finding("f1", "SUGGESTION", 2), finding("f2", "CRITICAL", 2)])}
      />,
    );
    const cited = rowOf("const a = 1;");
    expect(cited).toHaveTextContent("blocker");
    expect(cited.style.boxShadow).toBe("inset 3px 0 0 var(--crit)");
    expect(screen.queryByText("suggestion")).toBeNull();

    const plain = rowOf("src/a.ts context");
    expect(plain.style.boxShadow).toBe("");
    expect(screen.getAllByText(/^card:/)).toHaveLength(2);
  });

  it("hiding findings hides the cards but keeps the line mark", () => {
    renderWithProviders(
      <DiffViewer
        files={[file("src/a.ts", "const a = 1;")]}
        findings={api([finding("f1", "WARNING", 2)], false)}
      />,
    );
    expect(rowOf("const a = 1;")).toHaveTextContent("warning");
    expect(screen.queryByText(/^card:/)).toBeNull();
  });

  it("without a findings api the diff renders no marks", () => {
    renderWithProviders(<DiffViewer files={[file("src/a.ts", "const a = 1;")]} />);
    expect(rowOf("const a = 1;").style.boxShadow).toBe("");
    expect(rowOf("const a = 1;")).not.toHaveTextContent(/blocker|warning|suggestion/);
  });
});
