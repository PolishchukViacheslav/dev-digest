import { stringify as yamlStringify } from 'yaml';
import { AgentManifest } from '@devdigest/shared';
import { agentSlug } from './slug.js';
import { CI_MANIFEST_DIR } from '../constants.js';

/**
 * Build an AgentManifest from agent properties and (already unique) skill slugs.
 * Validates against the one shared Zod schema the runner also uses (CI-AC8).
 */
export function buildManifest(input: {
  name: string;
  provider: string;
  model: string;
  systemPrompt: string;
  skillSlugs: string[];
  agentVersion: number;
  ciFailOn: string;
  strategy?: string;
}): AgentManifest {
  if (new Set(input.skillSlugs).size !== input.skillSlugs.length) {
    throw new Error('Skill slugs must be unique: each one names its own .devdigest/skills/<slug>.md');
  }
  return AgentManifest.parse({
    name: input.name,
    provider: input.provider || 'openrouter',
    model: input.model,
    system_prompt: input.systemPrompt,
    skills: input.skillSlugs,
    strategy: input.strategy || 'auto',
    ci_fail_on: input.ciFailOn || 'critical',
    manifest_version: input.agentVersion,
  });
}

/** Convert an AgentManifest to YAML (fixed key order, so the file is stable between exports). */
export function manifestToYaml(manifest: AgentManifest): string {
  const data = {
    name: manifest.name,
    provider: manifest.provider,
    model: manifest.model,
    system_prompt: manifest.system_prompt,
    skills: manifest.skills,
    strategy: manifest.strategy,
    ci_fail_on: manifest.ci_fail_on,
    manifest_version: manifest.manifest_version,
  };

  return yamlStringify(data, { indent: 2 });
}

/**
 * The manifest path for an agent name, e.g. `.devdigest/agents/my-agent.yaml`.
 * An installation stores this path and reuses it on updates, so a rename never leaves two manifests.
 */
export function manifestPath(agentName: string): string {
  return `${CI_MANIFEST_DIR}/${agentSlug(agentName)}.yaml`;
}
