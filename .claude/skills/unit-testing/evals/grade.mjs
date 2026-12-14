#!/usr/bin/env node
/**
 * Grades skill-creator runs of the unit-testing cases (no dependencies, Node >= 22).
 *
 *   node .claude/skills/unit-testing/evals/grade.mjs <iteration-dir> [--llm-only] [--judge-model haiku] [--votes 3]
 *
 * <iteration-dir> is a skill-creator iteration, e.g. .claude/skills/unit-testing-workspace/iteration-1.
 * Each <case>/<config>/ (or <case>/<config>/run-N/) with an outputs/ folder is one run.
 *
 * - `type: regex` graders are checked by code against the target file (contains / not_contains / count:N).
 * - `type: llm` graders go to a judge (`claude -p --model <judge>`, majority of N votes). The judge sees
 *   the run's test file and a fresh vitest run of it (subagent traces are not saved).
 * - `--llm-only` judges EVERY grader by its description with the LLM instead (writes grading.llm-only.json):
 *   that is how the regex graders were cross-checked against the LLM before they replaced it.
 *
 * Writes grading.json (or grading.llm-only.json) per run in the skill-creator schema
 * ({ expectations: [{ text, passed, evidence }], summary, timing }).
 */

import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const CASES_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(CASES_DIR, "../../../..");
const VITEST = join(REPO_ROOT, "evals/node_modules/.bin/vitest");

const args = process.argv.slice(2);
const iterationDir = resolve(args.find((a) => !a.startsWith("--")) ?? "");
const llmOnly = args.includes("--llm-only");
const opt = (name, dflt) => {
  const i = args.indexOf(name);
  return i === -1 ? dflt : args[i + 1];
};
const judgeModel = opt("--judge-model", "haiku");
const votes = Number(opt("--votes", "3"));
if (!existsSync(iterationDir)) {
  console.error("usage: node grade.mjs <iteration-dir> [--llm-only] [--judge-model haiku] [--votes 3]");
  process.exit(1);
}

/** Parse one grader file: frontmatter keys, the `# description` line, and the body. */
function parseGrader(file) {
  const raw = readFileSync(file, "utf8");
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) throw new Error(`bad grader frontmatter: ${file}`);
  const meta = { id: basename(file, ".md"), description: "", body: m[2].trim() };
  for (const line of m[1].split("\n")) {
    if (line.startsWith("#")) meta.description = line.replace(/^#\s*/, "");
    const kv = line.match(/^(\w+):\s*(.*)$/);
    if (kv) meta[kv[1]] = kv[2].trim();
  }
  if (meta.target) meta.path = meta.target.match(/path:\s*([^},\s]+)/)?.[1];
  meta.text = meta.type === "llm" ? meta.body : meta.description;
  return meta;
}

const lineOf = (text, index) => text.slice(0, index).split("\n").length;
const snippet = (s) => s.replace(/\s+/g, " ").trim().slice(0, 160);

/** Code check for a `type: regex` grader. */
function gradeRegex(g, outputs) {
  const file = join(outputs, g.path);
  if (!existsSync(file)) return { passed: false, evidence: `${g.path} was not produced` };
  const text = readFileSync(file, "utf8");
  const flags = (g.flags ?? "").replace(/g/g, "");
  if (g.match.startsWith("count:")) {
    const want = Number(g.match.slice(6));
    const got = [...text.matchAll(new RegExp(g.body, flags + "g"))].length;
    return { passed: got === want, evidence: `${got} match(es), expected ${want}` };
  }
  const hit = new RegExp(g.body, flags).exec(text);
  if (g.match === "contains") {
    return hit
      ? { passed: true, evidence: `line ${lineOf(text, hit.index)}: ${snippet(hit[0])}` }
      : { passed: false, evidence: "pattern not found" };
  }
  if (!hit) return { passed: true, evidence: "no violation found" };
  // A whole-file rule (anchored lookaheads) matches the empty string at offset 0: say so instead of
  // pointing at line 1.
  if (hit[0] === "") return { passed: false, evidence: "whole-file rule violated (see the grader description)" };
  return { passed: false, evidence: `violation at line ${lineOf(text, hit.index)}: ${snippet(hit[0])}` };
}

/** Fresh vitest run of the outputs folder, for the judge. */
function vitestRun(outputs) {
  const r = spawnSync(VITEST, ["run", "--reporter=default", "--no-color"], { cwd: outputs, encoding: "utf8", timeout: 120_000 });
  return `${r.stdout ?? ""}${r.stderr ?? ""}`.trim().slice(-4000) + `\n(exit code ${r.status})`;
}

const JUDGE_CWD = mkdtempSync(join(tmpdir(), "unit-testing-judge-"));
let judgeCostUsd = 0;

/** One judge vote over several statements. Returns Map(id → {passed, evidence}) or null. */
function judgeOnce(prompt) {
  const r = spawnSync(
    "claude",
    ["-p", "--model", judgeModel, "--tools", "", "--output-format", "json", "--no-session-persistence", "--strict-mcp-config"],
    { cwd: JUDGE_CWD, input: prompt, encoding: "utf8", timeout: 300_000 },
  );
  try {
    const env = JSON.parse(r.stdout);
    judgeCostUsd += env.total_cost_usd ?? 0;
    const txt = String(env.result ?? "").replace(/```(?:json)?/g, "");
    const obj = JSON.parse(txt.slice(txt.indexOf("{"), txt.lastIndexOf("}") + 1));
    return new Map(obj.results.map((x) => [x.id, { passed: Boolean(x.passed), evidence: String(x.evidence ?? "") }]));
  } catch {
    console.error(`  judge reply not parseable: ${(r.stdout || r.stderr || "").slice(0, 200)}`);
    return null;
  }
}

/** Majority vote of the judge over the given graders for one run. */
function gradeLlm(graders, outputs, testFile) {
  const code = existsSync(join(outputs, testFile)) ? readFileSync(join(outputs, testFile), "utf8") : "(file not produced)";
  const listed = graders.map((g) => `- id: ${g.id}\n  statement: ${g.text}`).join("\n");
  const prompt =
    "You are a strict, blind grader of a unit-test file. For each statement decide PASS or FAIL independently.\n" +
    "PASS only with a verbatim quote from the TEST FILE or the VITEST RUN as evidence. Reply with ONLY minified JSON:\n" +
    '{"results":[{"id":"<id>","passed":true,"evidence":"<verbatim quote or reason>"}]}\n\n' +
    `## STATEMENTS\n${listed}\n\n## TEST FILE (${testFile})\n\`\`\`ts\n${code}\n\`\`\`\n\n## VITEST RUN\n\`\`\`\n${vitestRun(outputs)}\n\`\`\`\n`;
  const ballots = [];
  for (let i = 0; i < votes; i++) {
    const b = judgeOnce(prompt);
    if (b) ballots.push(b);
  }
  const out = new Map();
  for (const g of graders) {
    const cast = ballots.map((b) => b.get(g.id)).filter(Boolean);
    const yes = cast.filter((v) => v.passed).length;
    const passed = cast.length > 0 && yes * 2 > cast.length;
    const pick = cast.find((v) => v.passed === passed);
    out.set(g.id, { passed, evidence: `${yes}/${cast.length} PASS votes — ${pick?.evidence ?? "no judge reply"}` });
  }
  return out;
}

function runDirs(configDir) {
  if (existsSync(join(configDir, "outputs"))) return [configDir];
  return readdirSync(configDir)
    .map((d) => join(configDir, d))
    .filter((d) => statSync(d).isDirectory() && existsSync(join(d, "outputs")));
}

const report = [];
for (const caseName of readdirSync(iterationDir).sort()) {
  const caseDir = join(iterationDir, caseName);
  if (!existsSync(join(caseDir, "eval_metadata.json")) || !existsSync(join(CASES_DIR, caseName, "graders"))) continue;
  const graders = readdirSync(join(CASES_DIR, caseName, "graders"))
    .filter((f) => f.endsWith(".md"))
    .sort()
    .map((f) => parseGrader(join(CASES_DIR, caseName, "graders", f)));
  const testFile = graders.find((g) => g.path)?.path ?? `${caseName}.test.ts`;

  for (const config of readdirSync(caseDir).sort()) {
    const configDir = join(caseDir, config);
    if (!statSync(configDir).isDirectory()) continue;
    for (const run of runDirs(configDir)) {
      const outputs = join(run, "outputs");
      const llmGraders = llmOnly ? graders : graders.filter((g) => g.type === "llm");
      const llm = llmGraders.length ? gradeLlm(llmGraders, outputs, testFile) : new Map();
      const expectations = graders.map((g) => {
        const r = llmOnly || g.type === "llm" ? llm.get(g.id) : gradeRegex(g, outputs);
        return { text: g.text, passed: r.passed, evidence: `[${llmOnly || g.type === "llm" ? "llm" : "code"}] ${r.evidence}`, grader: g.id };
      });
      const passed = expectations.filter((e) => e.passed).length;
      const timingFile = join(run, "timing.json");
      const timing = existsSync(timingFile) ? JSON.parse(readFileSync(timingFile, "utf8")) : {};
      const grading = {
        expectations,
        summary: { passed, failed: expectations.length - passed, total: expectations.length, pass_rate: +(passed / expectations.length).toFixed(2) },
        timing: { executor_duration_seconds: timing.total_duration_seconds ?? null, total_duration_seconds: timing.total_duration_seconds ?? null },
        grader: { mode: llmOnly ? "llm-only" : "code+llm", judge_model: judgeModel, votes },
      };
      writeFileSync(join(run, llmOnly ? "grading.llm-only.json" : "grading.json"), JSON.stringify(grading, null, 2));
      report.push({ caseName, run: run.slice(caseDir.length + 1), passed, total: expectations.length, expectations });
      console.log(`${caseName}/${run.slice(caseDir.length + 1)}: ${passed}/${expectations.length}`);
      for (const e of expectations) console.log(`   ${e.passed ? "PASS" : "FAIL"}  ${e.grader}  ${e.evidence.slice(0, 140)}`);
    }
  }
}
console.log(`\njudge cost (claude -p total_cost_usd): $${judgeCostUsd.toFixed(4)}`);
