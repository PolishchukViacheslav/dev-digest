import type { Metadata } from "next";
import { Suspense } from "react";
import { AgentPerformanceView } from "./_components/AgentPerformanceView/AgentPerformanceView";

/* Route: /agent-performance. Thin server entry; the view reads `?days=` (useSearchParams), so it
   renders inside a Suspense boundary. */
export const metadata: Metadata = { title: "Agent Performance — DevDigest" };

export default function AgentPerformancePage() {
  return (
    <Suspense fallback={null}>
      <AgentPerformanceView />
    </Suspense>
  );
}
