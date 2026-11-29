/** Smart Diff — role order and classification rules (first matching rule wins). */

export type SmartDiffRole = "core" | "tests" | "wiring" | "docs" | "boilerplate";

/** Display order of the groups on the Files changed tab. */
export const ROLE_ORDER: SmartDiffRole[] = ["core", "tests", "wiring", "docs", "boilerplate"];

/** Groups collapsed on open (unless one of their files has a finding). */
export const COLLAPSED_BY_DEFAULT: ReadonlySet<SmartDiffRole> = new Set(["docs", "boilerplate"]);

export const ROLE_COLOR: Record<SmartDiffRole, string> = {
  core: "var(--accent)",
  tests: "var(--success, #3fb950)",
  wiring: "var(--warning, #d29922)",
  docs: "var(--info, #58a6ff)",
  boilerplate: "var(--text-muted)",
};

interface Rule {
  role: SmartDiffRole;
  test: (path: string, base: string, segments: string[]) => boolean;
}

const LOCK_FILES = new Set(["pnpm-lock.yaml", "package-lock.json", "yarn.lock"]);

/**
 * Checked top to bottom. Order is a decision, not an accident:
 *  - snapshots before tests  → `__tests__/__snapshots__/x.snap` is boilerplate
 *  - `.claude/**` before docs → agent/skill markdown is wiring (it changes agent behaviour)
 *  - tests before docs        → `e2e/README.md` is tests
 */
export const RULES: Rule[] = [
  {
    role: "boilerplate",
    test: (_p, base, seg) =>
      base.endsWith(".lock") ||
      LOCK_FILES.has(base) ||
      seg[0] === "dist" ||
      seg[0] === "build" ||
      seg.includes("__snapshots__") ||
      base.endsWith(".snap") ||
      base.includes(".generated.") ||
      base.endsWith(".min.js"),
  },
  {
    role: "tests",
    test: (p, base, seg) =>
      /\.(test|spec)\.tsx?$/.test(base) ||
      seg.slice(0, -1).some((s) => s === "test" || s === "tests" || s === "__tests__") ||
      p.startsWith("e2e/"),
  },
  {
    role: "wiring",
    test: (p, base) =>
      base === "index.ts" ||
      base === "index.js" ||
      base.includes(".config.") ||
      /^tsconfig.*\.json$/.test(base) ||
      base.startsWith(".eslintrc") ||
      base.startsWith(".env") ||
      /^docker-compose.*\.ya?ml$/.test(base) ||
      p.startsWith(".github/") ||
      p.startsWith(".claude/"),
  },
  {
    role: "docs",
    test: (p, base) =>
      base.endsWith(".md") ||
      p.startsWith("docs/") ||
      base.startsWith("README") ||
      base.startsWith("CHANGELOG") ||
      base === "LICENSE",
  },
];
