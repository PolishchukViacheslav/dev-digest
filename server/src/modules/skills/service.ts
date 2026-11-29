import type {
  Skill,
  SkillImportPreview,
  SkillSource,
  SkillStats,
  SkillType,
  SkillVersion,
} from '@devdigest/shared';
import { strFromU8, unzipSync } from 'fflate';
import { ValidationError } from '../../platform/errors.js';
import type { SkillStore } from './ports.js';
import { extractMarkdownTitle, pickSkillMarkdown, stemFromFilename } from './helpers.js';
import { MAX_IMPORT_BYTES } from './constants.js';

export interface CreateSkillInput {
  name: string;
  description?: string;
  type?: SkillType;
  source?: SkillSource;
  body: string;
  enabled?: boolean;
  evidenceFiles?: string[];
}

export interface UpdateSkillInput {
  name?: string;
  description?: string;
  type?: SkillType;
  source?: SkillSource;
  body?: string;
  enabled?: boolean;
  version_message?: string;
}

export interface SkillsServiceDeps {
  skills: SkillStore;
}

/**
 * Skills use cases. A skill = name + description + type + source + markdown
 * body + enabled; body changes are versioned by the store.
 */
export class SkillsService {
  constructor(private readonly deps: SkillsServiceDeps) {}

  list(workspaceId: string): Promise<Skill[]> {
    return this.deps.skills.list(workspaceId);
  }

  get(workspaceId: string, id: string): Promise<Skill | undefined> {
    return this.deps.skills.getById(workspaceId, id);
  }

  delete(workspaceId: string, id: string): Promise<boolean> {
    return this.deps.skills.remove(workspaceId, id);
  }

  create(workspaceId: string, input: CreateSkillInput): Promise<Skill> {
    return this.deps.skills.insert({
      workspaceId,
      name: input.name,
      description: input.description ?? '',
      type: input.type ?? 'custom',
      source: input.source ?? 'manual',
      body: input.body,
      ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
      ...(input.evidenceFiles !== undefined ? { evidenceFiles: input.evidenceFiles } : {}),
    });
  }

  update(workspaceId: string, id: string, patch: UpdateSkillInput): Promise<Skill | undefined> {
    const { version_message, ...rest } = patch;
    return this.deps.skills.update(workspaceId, id, {
      ...rest,
      ...(version_message !== undefined ? { message: version_message } : {}),
    });
  }

  /** Body history, newest first; undefined when the skill isn't in this workspace. */
  async listVersions(workspaceId: string, skillId: string): Promise<SkillVersion[] | undefined> {
    if (!(await this.deps.skills.getById(workspaceId, skillId))) return undefined;
    return this.deps.skills.listVersions(skillId);
  }

  /** Restore an old body as a new version; undefined when the skill or version is missing. */
  async restore(workspaceId: string, skillId: string, version: number): Promise<Skill | undefined> {
    if (!(await this.deps.skills.getById(workspaceId, skillId))) return undefined;
    const body = await this.deps.skills.getVersionBody(skillId, version);
    if (body === undefined) return undefined;
    return this.deps.skills.update(workspaceId, skillId, {
      body,
      message: `Restored from version ${version}`,
    });
  }

  async stats(workspaceId: string, skillId: string): Promise<SkillStats | undefined> {
    if (!(await this.deps.skills.getById(workspaceId, skillId))) return undefined;
    return this.deps.skills.stats(skillId);
  }

  /**
   * Preview of what an uploaded `.md` or `.zip` would create — nothing is
   * persisted. The client shows it, the user confirms, then it POSTs /skills.
   */
  importPreview(filename: string, base64: string): SkillImportPreview {
    const buf = Buffer.from(base64, 'base64');
    if (buf.byteLength > MAX_IMPORT_BYTES) {
      throw new ValidationError(`File too large: ${buf.byteLength} bytes (max ${MAX_IMPORT_BYTES})`);
    }
    const lower = filename.toLowerCase();

    if (lower.endsWith('.md')) {
      const body = buf.toString('utf-8');
      return preview(extractMarkdownTitle(body) ?? stemFromFilename(filename), body, []);
    }

    if (lower.endsWith('.zip')) {
      let entries: Record<string, Uint8Array>;
      try {
        entries = unzipSync(new Uint8Array(buf));
      } catch {
        throw new ValidationError('Could not read the zip archive');
      }
      const paths = Object.keys(entries);
      const mdPath = pickSkillMarkdown(paths);
      const bytes = mdPath ? entries[mdPath] : undefined;
      if (!mdPath || !bytes) throw new ValidationError('No .md file found in the zip archive');
      const body = strFromU8(bytes);
      const ignored = paths.filter((p) => p !== mdPath && !p.endsWith('/'));
      return preview(extractMarkdownTitle(body) ?? stemFromFilename(mdPath), body, ignored);
    }

    throw new ValidationError(`Unsupported file type: "${filename}". Only .md and .zip are supported.`);
  }
}

function preview(name: string, body: string, ignored: string[]): SkillImportPreview {
  return { name, description: '', type: 'custom', source: 'imported_url', body, ignored_files: ignored };
}
