import { Suspense } from 'react';
import { AgentPerformanceView } from './_components/AgentPerformanceView';

/**
 * Agent Performance page — compares agents by quality and cost metrics.
 * T4: Render period selector, summary cards, agent rows with toggle, cost breakdown.
 */

export default function AgentPerformancePage() {
  return (
    <main className="flex flex-col gap-8 p-6">
      <Suspense fallback={<div>Loading Agent Performance...</div>}>
        <AgentPerformanceView />
      </Suspense>
    </main>
  );
}
