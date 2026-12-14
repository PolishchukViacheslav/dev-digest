/**
 * CI job summary for one eval job: reads the records this job wrote (results/records.jsonl) and
 * prints a markdown table — test, outcome, score, failed practices, turns, tokens — to stdout and,
 * in GitHub Actions, to $GITHUB_STEP_SUMMARY. This replaces uploading results/ as an artifact:
 * model outputs never leave the runner, and every string that reaches the summary is redacted
 * (the OpenRouter key and anything shaped like an API key or bearer token).
 *
 *   node scripts/ci-summary.mjs "<title>"
 */

import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const RECORDS = join(dirname(fileURLToPath(import.meta.url)), "..", "results", "records.jsonl");
const title = process.argv[2] ?? "evals";

const secrets = [process.env.OPENROUTER_API_KEY].filter((s) => s && s.length >= 8);
function redact(text) {
  let out = String(text ?? "");
  for (const s of secrets) out = out.split(s).join("***");
  return out
    .replace(/\bsk-[A-Za-z0-9_-]{8,}/g, "sk-***")
    .replace(/\b(gh[pousr]_)[A-Za-z0-9]{8,}/g, "$1***")
    .replace(/(Bearer\s+)[A-Za-z0-9._-]{8,}/gi, "$1***")
    .replace(/\|/g, "\\|")
    .replace(/\s+/g, " ")
    .slice(0, 200);
}

const rows = existsSync(RECORDS)
  ? readFileSync(RECORDS, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))
  : [];

const lines = [`### ${redact(title)}`, ""];
if (rows.length === 0) {
  lines.push("No eval records were written (the run crashed before any case finished).");
} else {
  lines.push("| test | outcome | score | failed practices | turns | tokens in→out |", "|---|---|---|---|---|---|");
  let tokIn = 0;
  let tokOut = 0;
  for (const r of rows) {
    const name = r.nodeid.split(" > ").slice(-1)[0];
    const failed = (r.practices ?? []).filter((p) => !p.passed).map((p) => p.practice);
    const m = r.metrics ?? {};
    const j = r.judge_metrics ?? {};
    tokIn += (m.inputTokens ?? 0) + (j.inputTokens ?? 0);
    tokOut += (m.outputTokens ?? 0) + (j.outputTokens ?? 0);
    const infra =
      r.infra_error || ((m.toolCallCount ?? 0) === 0 && (r.backend ?? "subscription") !== "openrouter" && (m.outputTokens ?? 0) === 0);
    lines.push(
      `| ${redact(name)} | ${infra ? "INFRA (not a measurement)" : r.outcome ? "pass" : "FAIL"} | ${r.score === undefined ? "—" : Math.round(r.score * 100) + "%"} | ` +
        `${failed.length ? failed.map(redact).join("<br>") : "—"} | ${r.num_turns ?? "—"} | ${m.inputTokens ?? 0}→${m.outputTokens ?? 0} |`,
    );
  }
  const model = [...new Set(rows.map((r) => r.model).filter(Boolean))].join(", ");
  const judge = [...new Set(rows.map((r) => r.judge_model).filter(Boolean))].join(", ");
  lines.push("", `model: ${redact(model) || "—"} · judge: ${redact(judge) || "—"} · total tokens (task + judge): ${tokIn} in → ${tokOut} out`);
}

const md = lines.join("\n") + "\n";
process.stdout.write(md);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
