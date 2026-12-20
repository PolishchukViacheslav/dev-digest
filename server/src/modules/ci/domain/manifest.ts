import { stringify as yamlStringify } from 'yaml';
import { AgentManifest } from '@devdigest/shared';
import { deduplicateSlugs, agentSlug } from './slug.js';

/**
 * Build an AgentManifest from agent properties and skill slugs.
 * Validates against the shared Zod schema.
 */
export function buildManifest(input: {
  name: string;
  provider: string;
  model: string;
  systemPrompt: string;
  skillSlugs: string[];
  agentVersion: number;
  ciFailOn: string;
}): AgentManifest {
  const deduped = deduplicateSlugs(input.skillSlugs);

  const manifest: AgentManifest = {
    name: input.name,
    provider: (input.provider as any) || 'openrouter',
    model: input.model,
    system_prompt: input.systemPrompt,
    skills: deduped,
    strategy: 'auto',
    ci_fail_on: (input.ciFailOn as any) || 'critical',
    manifest_version: input.agentVersion,
  };

  return AgentManifest.parse(manifest);
}

/**
 * Convert an AgentManifest to YAML string.
 */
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
 * Generate the manifest path for an agent slug.
 * Example: `.devdigest/agents/my-agent.yaml`
 */
export function manifestPath(agentName: string): string {
  const slug = agentSlug(agentName);
  return `.devdigest/agents/${slug}.yaml`;
}
