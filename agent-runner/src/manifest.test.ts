import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadManifest, findManifestPath, loadAgentManifest } from './manifest.js';
import { RunnerError } from './errors.js';

const VALID_MANIFEST_YAML = `
name: "Security Reviewer"
provider: "openrouter"
model: "deepseek/deepseek-v4-flash"
system_prompt: "Review this PR for security issues."
skills: ["security-basics"]
strategy: "auto"
ci_fail_on: "critical"
`;

describe('manifest loading + validation (AC-20)', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'devdigest-runner-manifest-'));
    mkdirSync(path.join(dir, 'agents'), { recursive: true });
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('loads and validates a well-formed manifest against the AgentManifest schema', () => {
    writeFileSync(path.join(dir, 'agents', 'security-reviewer.yaml'), VALID_MANIFEST_YAML);

    const manifest = loadManifest(dir);

    expect(manifest.name).toBe('Security Reviewer');
    expect(manifest.model).toBe('deepseek/deepseek-v4-flash');
    expect(manifest.skills).toEqual(['security-basics']);
    expect(manifest.ci_fail_on).toBe('critical');
  });

  it('fails clearly when the manifest fails schema validation (bad ci_fail_on)', () => {
    writeFileSync(
      path.join(dir, 'agents', 'bad.yaml'),
      `
name: "Bad Agent"
model: "gpt-4.1"
system_prompt: "review"
ci_fail_on: "sometimes"
`,
    );

    expect(() => loadManifest(dir)).toThrow(RunnerError);
    expect(() => loadManifest(dir)).toThrow(/failed validation/i);
  });

  it('fails clearly when the manifest is missing required fields', () => {
    writeFileSync(path.join(dir, 'agents', 'incomplete.yaml'), 'name: "No model or prompt"\n');
    expect(() => loadManifest(dir)).toThrow(RunnerError);
  });

  it('fails clearly when no manifest file exists', () => {
    rmSync(path.join(dir, 'agents', ), { recursive: true, force: true });
    expect(() => findManifestPath(dir)).toThrow(/not found/i);
  });

  it('fails clearly when more than one manifest file exists', () => {
    writeFileSync(path.join(dir, 'agents', 'a.yaml'), VALID_MANIFEST_YAML);
    writeFileSync(path.join(dir, 'agents', 'b.yaml'), VALID_MANIFEST_YAML);
    expect(() => findManifestPath(dir)).toThrow(/exactly one/i);
  });

  it('fails clearly on malformed YAML', () => {
    writeFileSync(path.join(dir, 'agents', 'broken.yaml'), 'name: "unterminated\n  bad: [1, 2\n');
    const manifestPath = path.join(dir, 'agents', 'broken.yaml');
    expect(() => loadAgentManifest(manifestPath)).toThrow(RunnerError);
  });

  it('rejects invalid skill slugs (must match ^[a-z0-9][a-z0-9-]{0,63}$)', () => {
    // Valid slugs: lowercase alphanumeric + hyphens, starts with alphanumeric, max 64 chars
    writeFileSync(
      path.join(dir, 'agents', 'bad-skills.yaml'),
      `
name: "Agent with bad skills"
provider: "openrouter"
model: "gpt-4"
system_prompt: "Review"
skills:
  - "InvalidCapital"
  - "skill_with_underscore"
  - "123-starts-with-number"
strategy: "auto"
ci_fail_on: "critical"
`,
    );

    expect(() => loadManifest(dir)).toThrow(RunnerError);
    expect(() => loadManifest(dir)).toThrow(/failed validation/i);
  });

  it('accepts valid skill slugs', () => {
    writeFileSync(
      path.join(dir, 'agents', 'good-skills.yaml'),
      `
name: "Agent with valid skills"
provider: "openrouter"
model: "gpt-4"
system_prompt: "Review"
skills:
  - "security-basics"
  - "performance-audit"
  - "best-practices"
  - "a"
  - "1test2"
strategy: "auto"
ci_fail_on: "critical"
`,
    );

    const manifest = loadManifest(dir);
    expect(manifest.skills).toEqual(['security-basics', 'performance-audit', 'best-practices', 'a', '1test2']);
  });

  it('allows empty skills array', () => {
    writeFileSync(
      path.join(dir, 'agents', 'no-skills.yaml'),
      `
name: "Agent with no skills"
provider: "openrouter"
model: "gpt-4"
system_prompt: "Review"
skills: []
strategy: "auto"
ci_fail_on: "critical"
`,
    );

    const manifest = loadManifest(dir);
    expect(manifest.skills).toEqual([]);
  });

  it('allows null/missing skills field (transforms to empty array)', () => {
    writeFileSync(
      path.join(dir, 'agents', 'null-skills.yaml'),
      `
name: "Agent without skills field"
provider: "openrouter"
model: "gpt-4"
system_prompt: "Review"
strategy: "auto"
ci_fail_on: "critical"
`,
    );

    const manifest = loadManifest(dir);
    expect(manifest.skills).toEqual([]);
  });
});
