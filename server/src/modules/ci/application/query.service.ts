import { CiInstallation, CiRun } from '@devdigest/shared';
import type { CiStore } from '../ports.js';

export interface CiQueryServiceDeps {
  store: CiStore;
}

export class CiQueryService {
  constructor(private deps: CiQueryServiceDeps) {}

  /**
   * Get all CI installations for an agent.
   */
  async getInstallations(workspaceId: string, agentId: string): Promise<CiInstallation[]> {
    return this.deps.store.listInstallations(workspaceId, agentId);
  }

  /**
   * Get CI runs with optional filters.
   */
  async getRuns(
    workspaceId: string,
    filter?: {
      days?: 7 | 30 | 90;
      agent?: string;
      repo?: string;
      status?: string;
      source?: string;
      limit?: number;
    },
  ): Promise<
    Array<
      CiRun & {
        agent_name: string | null;
      }
    >
  > {
    return this.deps.store.listRuns(workspaceId, filter);
  }
}
