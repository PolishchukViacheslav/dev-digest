import { stringify as yamlStringify } from 'yaml';
import { AgentManifest } from '@devdigest/shared';
import { agentSlug } from './slug.js';
import { CI_MANIFEST_DIR } from '../constants.js';

/**
 * The provider every exported manifest names. The runner calls OpenRouter only and the target repository holds only
 * `OPENROUTER_API_KEY`, so the manifest says what CI really runs whatever provider the agent uses in the studio (CI-AC39).
 */
export const CI_PROVIDER = 'openrouter' as const;

/**
 * The agent's model as an OpenRouter model id (CI-AC39):
 * - an OpenRouter agent's id, or any id that already has a vendor prefix (`vendor/model`), is kept;
 * - OpenAI ids get the `openai/` prefix (`gpt-4o` → `openai/gpt-4o`);
 * - Anthropic ids get the `anthropic/` prefix without the date or `-latest` suffix and with version dashes as dots,
 *   which is how OpenRouter names them (`claude-sonnet-4-5-20250929` → `anthropic/claude-sonnet-4.5`).
 */
export function openRouterModelId(provider: string, model: string): string {
  const id = model.trim();
  if (!id || provider === CI_PROVIDER || id.includes('/')) return id;
  if (provider === 'anthropic') {
    const base = id.replace(/-(\d{8}|latest)$/, '').replace(/(?<=\d)-(?=\d)/g, '.');
    return `anthropic/${base}`;
  }
  return `${provider}/${id}`;
}

/**
 * Build an AgentManifest from agent properties and (already unique) skill slugs.
 * Validates against the one shared Zod schema the runner also uses (CI-AC8). The provider is always OpenRouter and the
 * model an OpenRouter id, so the preview, the committed file and the CI run name the same model (CI-AC39).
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
    provider: CI_PROVIDER,
    model: openRouterModelId(input.provider, input.model),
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
