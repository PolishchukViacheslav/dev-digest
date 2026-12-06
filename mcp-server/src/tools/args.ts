/** Argument schemas shared by several tools, so names and hints stay identical. */
import { z } from 'zod';

export const RepoArg = z
  .string()
  .min(1)
  .describe('Repository as owner/name, e.g. "ai-agentic-engineering-neo/dev-digest" (a bare name works if unique, so does the DevDigest repo id).');

export const PrArg = z.number().int().positive().describe('Pull request number on GitHub, e.g. 3.');

export const AgentArg = z
  .string()
  .min(1)
  .describe('Reviewer agent name (e.g. "Security Reviewer") or id from list_agents.');
