import type { Metadata } from "next";
import { Suspense } from "react";
import { MultiAgentView } from "./_components/MultiAgentView/MultiAgentView";

/* Route: /multi-agent. Thin server entry: the page keeps the shown run, the layout and the open trace in the
   URL (?run, ?new, ?pr, ?agents, ?view, ?trace), so the client view sits under a Suspense boundary
   (useSearchParams). */
export const metadata: Metadata = { title: "Multi-Agent Review — DevDigest" };

export default function MultiAgentPage() {
  return (
    <Suspense>
      <MultiAgentView />
    </Suspense>
  );
}
