import type { Metadata } from "next";
import { EvalDashboardView } from "./_components/EvalDashboardView/EvalDashboardView";

/* Route: /eval. Thin server entry; the workspace-scoped dashboard lives in _components/EvalDashboardView. */
export const metadata: Metadata = { title: "Eval Dashboard — DevDigest" };

export default function EvalPage() {
  return <EvalDashboardView />;
}
