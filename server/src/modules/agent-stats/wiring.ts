/**
 * Agent stats wiring — dependency injection setup.
 */

import type { Container } from '../../platform/container.js';
import { AgentStatsRepository } from './repository.js';
import { AgentStatsService } from './service.js';

export function createAgentStatsService(container: Container): AgentStatsService {
  const store = new AgentStatsRepository(container.db);
  return new AgentStatsService({ store });
}
