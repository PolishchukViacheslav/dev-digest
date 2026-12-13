import { z } from 'zod';

/**
 * Project Context — repo documents (specs, docs, insights) attached to agents
 * and skills and injected into the review prompt. Server source of truth;
 * client/src/vendor/shared holds a byte-for-byte copy.
 */

/** Token budget for the whole injected `## Project context` section. */
export const PROJECT_CONTEXT_TOKEN_BUDGET = 16_000;
/** Most documents a list response carries. */
export const MAX_LISTED_PROJECT_DOCS = 1_000;
/** Most paths one agent or skill may attach. */
export const MAX_ATTACHED_DOC_PATHS = 50;
/** Longest repo-relative path, in characters. */
export const MAX_DOC_PATH_CHARS = 512;

export const ProjectDocType = z.enum(['specs', 'docs', 'insights', 'other']);
export type ProjectDocType = z.infer<typeof ProjectDocType>;

export const ProjectDocStatus = z.enum(['ok', 'too_large', 'unreadable']);
export type ProjectDocStatus = z.infer<typeof ProjectDocStatus>;

const DocPath = z.string().min(1).max(MAX_DOC_PATH_CHARS);

export const ProjectDoc = z.object({
  path: DocPath,
  type: ProjectDocType,
  tokens: z.number().int().min(0).nullable(),
  status: ProjectDocStatus,
  used_by: z.number().int().min(0),
});
export type ProjectDoc = z.infer<typeof ProjectDoc>;

export const ProjectDocList = z.object({
  repo_id: z.string(),
  pattern: z.string(),
  cloned: z.boolean(),
  total_files: z.number().int().min(0),
  total_tokens: z.number().int().min(0),
  truncated: z.boolean(),
  docs: z.array(ProjectDoc).max(MAX_LISTED_PROJECT_DOCS),
});
export type ProjectDocList = z.infer<typeof ProjectDocList>;

export const ProjectDocContent = z.object({
  path: DocPath,
  type: ProjectDocType,
  tokens: z.number().int().min(0),
  /** At most 2 MB of decoded text. */
  content: z.string().max(2 * 1024 * 1024),
});
export type ProjectDocContent = z.infer<typeof ProjectDocContent>;

/** One ordered list per agent or skill; a save replaces the whole list. */
export const DocAttachments = z.object({
  paths: z
    .array(DocPath)
    .max(MAX_ATTACHED_DOC_PATHS)
    .refine((paths) => new Set(paths).size === paths.length, {
      message: 'paths must be unique',
    }),
});
export type DocAttachments = z.infer<typeof DocAttachments>;

/** A document an agent receives through a linked skill. */
export const InheritedDoc = z.object({
  path: DocPath,
  skill_id: z.string(),
  skill_name: z.string(),
});
export type InheritedDoc = z.infer<typeof InheritedDoc>;
