import { randomUUID } from 'node:crypto';
import { estimateTokens } from '@devdigest/reviewer-core';
import type { Container } from '../../platform/container.js';
import { redactSecrets } from '../../platform/redact.js';
import { DrizzleMemoryStore } from './repository.js';
import { MemoryService } from './service.js';
import type { EmbedPort } from './ports.js';

/**
 * The memory module's composition root. The embedder is resolved per call: it throws when embeddings are
 * disabled (or the OpenAI key is missing), which makes search fall back to keyword mode.
 */
export function createMemoryService(c: Container): MemoryService {
  const embed: EmbedPort = async (texts) => {
    try {
      return await (await c.embedder()).embed(texts);
    } catch {
      return null;
    }
  };
  return new MemoryService({
    store: new DrizzleMemoryStore(c.db),
    embed,
    clock: { now: () => new Date() },
    redact: redactSecrets,
    estimateTokens,
    newId: randomUUID,
  });
}
