#!/usr/bin/env node
// pr-self-review verdict. The only place that decides whether a change is blocked.
//
//   node gate.mjs --manifest <m> --stage deterministic              dependency-cruiser only (hook fail-fast)
//   node gate.mjs --manifest <m> --llm-claude-json <claude.json>    headless: `claude -p --output-format json` output
//   node gate.mjs --manifest <m> --llm-stdin                        interactive: {"findings":[…]} on stdin
//   node gate.mjs --manifest <m> --llm-json <file>                  same, from a file
//   node gate.mjs --manifest <m> --llm-status skipped:<why>|failed:<why>
//   node gate.mjs --manifest <m> --llm-claude-json <c> --verdicts <verifier.json>   headless + verifier session
//   node gate.mjs --criticals --llm-claude-json <c>                 print the CRITICAL findings to verify (JSON)
//   node gate.mjs --report <dir>                                    re-print a finished report (cache hit)
//
// Writes <dir>/report.json + report.md, appends <gitDir>/pr-self-review/runs.jsonl, prints a short summary.
// Exit: 0 pass (or PR_SELF_REVIEW_MODE=warn), 1 blocked, 2 usage or internal error.
// Env: PR_SELF_REVIEW_MODE=block|warn (default block) · PR_SELF_REVIEW_STRICT=1 (a failed LLM review blocks).
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { applyVerdicts, computeVerdict, criticalCandidates, groundFindings, parseClaudeOutput, renderMarkdown, renderSummary } from './lib.mjs';
import { contentReader, parseArgs, readJson, writeFile } from './io.mjs';

const gateMode = process.env.PR_SELF_REVIEW_MODE === 'warn' ? 'warn' : 'block';
const strict = process.env.PR_SELF_REVIEW_STRICT === '1';

function readLlm(args) {
  if (args['llm-status']) {
    const [status, ...why] = String(args['llm-status']).split(':');
    return { status: status === 'failed' ? 'failed' : 'skipped', reason: why.join(':').trim() || null, findings: [], costUsd: null };
  }
  if (args['llm-claude-json']) {
    const path = args['llm-claude-json'];
    if (!existsSync(path)) return { status: 'failed', reason: 'claude produced no output', findings: [], costUsd: null };
    return parseClaudeOutput(readFileSync(path, 'utf8'));
  }
  const text = args['llm-stdin'] ? readFileSync(0, 'utf8') : args['llm-json'] ? readFileSync(args['llm-json'], 'utf8') : null;
  if (text === null) return { status: 'pending', reason: null, findings: [], costUsd: null };
  try {
    const parsed = JSON.parse(text);
    const findings = Array.isArray(parsed) ? parsed : parsed.findings;
    if (!Array.isArray(findings)) throw new Error('no findings array');
    return { status: 'ok', reason: null, findings, costUsd: null };
  } catch (err) {
    return { status: 'failed', reason: `LLM findings are not valid JSON (${err.message})`, findings: [], costUsd: null };
  }
}

function finish(report, dir, { cached = false, quiet = false } = {}) {
  const reportPath = join(dir, 'report.md');
  if (!quiet || report.wouldBlock) process.stdout.write(renderSummary(report, { reportPath, cached }));
  return report.blocked ? 1 : 0;
}

function fromReport(dir) {
  const stored = readJson(join(dir, 'report.json'));
  const report = { ...stored, ...computeVerdict({ findings: stored.findings, llm: stored.llm, gateMode, strict }) };
  return finish(report, dir, { cached: true });
}

function gate(args) {
  const manifest = readJson(args.manifest);
  const { dir } = manifest;
  const deterministicOnly = args.stage === 'deterministic';
  const dcPath = join(dir, 'depcruise.json');
  const depcruise = existsSync(dcPath) ? readJson(dcPath) : { available: true, ran: false, findings: [] };
  const llm = deterministicOnly ? { status: 'pending', reason: null, findings: [], costUsd: null } : readLlm(args);
  if (args.verdicts && llm.status === 'ok') {
    const text = existsSync(args.verdicts) ? readFileSync(args.verdicts, 'utf8') : '';
    const v = text.trim() ? parseClaudeOutput(text, 'verdicts') : { status: 'failed', reason: 'the verifier produced no output (see verifier.stderr)', verdicts: [], costUsd: null };
    llm.verifier = { status: v.status, reason: v.reason ?? null };
    if (v.status === 'ok') llm.findings = applyVerdicts(llm.findings, v.verdicts);
    if (v.costUsd != null) llm.costUsd = (llm.costUsd ?? 0) + v.costUsd;
  }

  const llmFindings = llm.findings.map((f) => ({ ...f, source: 'llm' }));
  const { findings, dropped } = groundFindings([...depcruise.findings, ...llmFindings], manifest, contentReader(manifest.mode, manifest.root));
  const verdict = computeVerdict({ findings, llm, gateMode, strict });
  const report = {
    version: 1,
    key: manifest.key,
    mode: manifest.mode,
    gateMode,
    generatedAt: new Date().toISOString(),
    stage: deterministicOnly ? 'deterministic' : 'final',
    complete: !deterministicOnly && llm.status === 'ok',
    fileCount: manifest.files.length,
    ...verdict,
    llm: { status: llm.status, reason: llm.reason ?? null, costUsd: llm.costUsd ?? null, verifier: llm.verifier ?? null },
    depcruise: { available: depcruise.available !== false, ran: depcruise.ran === true, reason: depcruise.reason ?? null },
    findings,
    dropped,
    warnings: manifest.warnings ?? [],
  };
  writeFile(join(dir, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  writeFile(join(dir, 'report.md'), renderMarkdown(report));
  if (!deterministicOnly) {
    const run = { at: report.generatedAt, key: report.key, mode: report.mode, gateMode, blocked: report.blocked, wouldBlock: report.wouldBlock, counts: report.counts, llm: report.llm.status, costUsd: report.llm.costUsd, files: report.fileCount, dropped: dropped.length, downgraded: findings.filter((f) => f.downgradedFrom).length };
    appendFileSync(join(manifest.gitDir, 'pr-self-review', 'runs.jsonl'), `${JSON.stringify(run)}\n`);
  }
  return finish(report, dir, { quiet: deterministicOnly });
}

try {
  const args = parseArgs(process.argv.slice(2), ['manifest', 'report', 'stage', 'llm-claude-json', 'llm-json', 'llm-status', 'verdicts']);
  if (args.report) process.exit(fromReport(args.report));
  if (args.criticals) {
    const llm = readLlm(args);
    const list = llm.status === 'ok' ? criticalCandidates(llm.findings).map(({ f }, index) => ({ index, ...f })) : [];
    process.stdout.write(`${JSON.stringify(list, null, 2)}\n`);
    process.exit(0);
  }
  if (!args.manifest) throw new Error('usage: gate.mjs --manifest <dir>/manifest.json [--stage deterministic | --llm-…] | --report <dir>');
  process.exit(gate(args));
} catch (err) {
  process.stderr.write(`gate.mjs: ${err.message}\n`);
  process.exit(2);
}
