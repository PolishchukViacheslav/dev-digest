import type { CiInstallation, CiRun } from '@devdigest/shared';
import type { CiRunsFilter, CiStore } from '../ports.js';

export interface CiQueryServiceDeps {
  store: CiStore;
}

/** Read side of the CI module: an agent's installations and the workspace's CI runs. */
export class CiQueryService {
  constructor(private readonly deps: CiQueryServiceDeps) {}

  /** Installations of an agent with update_available, runs_ingested and last_run filled in. */
  async getInstallations(workspaceId: string, agentId: string): Promise<CiInstallation[]> {
    return this.deps.store.listInstallations(workspaceId, agentId);
  }

  /** CI runs, newest first, ≤ 200; every filter is applied by the store. */
  async getRuns(workspaceId: string, filter: CiRunsFilter = {}): Promise<CiRun[]> {
    return this.deps.store.listRuns(workspaceId, filter);
  }
}
