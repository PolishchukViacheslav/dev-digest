/**
 * Recompute per-practice pass rates straight from results/records.jsonl, so a report's numbers can
 * be checked against the raw rows instead of trusting a saved summary.
 *
 *   node scripts/practice-table.mjs --from <run_id> --to <run_id> [--match <nodeid substring>]
 *
 * Selects rows with from <= run_id <= to (run ids are UTC timestamps, e.g. 20261214T130404), groups
 * them by config (candidate = artifact injected, baseline = without it) and test, and prints a
 * markdown table: practice → pass rate per config, plus pass rate and mean judge score per test.
 */

import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const RECORDS = join(dirname(fileURLToPath(import.meta.url)), "..", "results", "records.jsonl");
const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i === -1 ? undefined : process.argv[i + 1];
};
const from = arg("--from") ?? "";
const to = arg("--to") ?? "￿";
const match = arg("--match") ?? "";

const windowRows = readFileSync(RECORDS, "utf8")
  .split("\n")
  .filter(Boolean)
  .map((l) => JSON.parse(l))
  .filter((r) => r.run_id >= from && r.run_id <= to && r.nodeid.includes(match));
// Same rule as src/records/stats.ts isInfraFailure: usage-limit / auth rows are not measurements.
const infra = (r) =>
  Boolean(r.infra_error) ||
  ((r.metrics?.toolCallCount ?? 0) === 0 && (r.backend ?? "subscription") !== "openrouter" && (r.metrics?.outputTokens ?? 0) === 0);
const rows = windowRows.filter((r) => !infra(r));
const excluded = windowRows.length - rows.length;

const configs = [...new Set(rows.map((r) => r.config))].sort((a, b) => (a === "candidate" ? -1 : b === "candidate" ? 1 : a.localeCompare(b)));
const tests = [...new Set(rows.map((r) => r.nodeid.split(" > ").slice(-1)[0]))].sort();
const pct = (p, n) => (n ? `${Math.round((100 * p) / n)}% (${p}/${n})` : "—");

console.log(`rows: ${rows.length} (excluded as infrastructure failures: ${excluded}) · run_id ${rows[0]?.run_id ?? "—"} … ${rows.at(-1)?.run_id ?? "—"} · configs: ${configs.join(", ")}`);
for (const t of tests) {
  const of = (c) => rows.filter((r) => r.config === c && r.nodeid.endsWith(t));
  console.log(`\n#### ${t}\n`);
  console.log(`| practice | ${configs.join(" | ")} |`);
  console.log(`|---|${configs.map(() => "---").join("|")}|`);
  const practices = [...new Set(rows.filter((r) => r.nodeid.endsWith(t)).flatMap((r) => (r.practices ?? []).map((p) => p.practice)))];
  for (const p of practices) {
    const cells = configs.map((c) => {
      const hits = of(c).flatMap((r) => (r.practices ?? []).filter((x) => x.practice === p));
      return pct(hits.filter((x) => x.passed).length, hits.length);
    });
    console.log(`| ${p.replace(/\|/g, "\\|")} | ${cells.join(" | ")} |`);
  }
  const passCells = configs.map((c) => pct(of(c).filter((r) => r.outcome).length, of(c).length));
  const scoreCells = configs.map((c) => {
    const s = of(c).map((r) => r.score).filter((x) => typeof x === "number");
    return s.length ? (s.reduce((a, b) => a + b, 0) / s.length).toFixed(2) : "—";
  });
  console.log(`| **test pass rate** | ${passCells.join(" | ")} |`);
  console.log(`| **mean judge score** | ${scoreCells.join(" | ")} |`);
}

const sum = (f) => rows.reduce((a, r) => a + (f(r) ?? 0), 0);
console.log(
  `\ntokens: task ${sum((r) => r.metrics?.inputTokens)} in → ${sum((r) => r.metrics?.outputTokens)} out · ` +
    `judge ${sum((r) => r.judge_metrics?.inputTokens)} in → ${sum((r) => r.judge_metrics?.outputTokens)} out · ` +
    `SDK cost estimate $${(sum((r) => r.metrics?.costUsd) + sum((r) => r.judge_metrics?.costUsd)).toFixed(2)} · ` +
    `models: ${[...new Set(rows.map((r) => r.model))].join(", ")} / judge ${[...new Set(rows.map((r) => r.judge_model).filter(Boolean))].join(", ")}`,
);
