"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { RunTraceDrawer } from "@/components/RunTraceDrawer/RunTraceDrawer";
import { TRACE_PARAM, withoutTraceHref } from "@/lib/traceLink";

/**
 * Opens the shared run-trace drawer in place for the run named in `?trace=<runId>`, the param every
 * "Trace" / "View trace" link of the page sets (CI Runs, the agent's CI and Stats tabs). Closing it
 * drops the param and keeps the rest of the URL. The drawer reads the agent and PR from the trace.
 */
export function RunTraceSlot() {
  const runId = useSearchParams()?.get(TRACE_PARAM);
  // Keyed by run: switching ?trace= starts from a fresh drawer (tab, open sections, copy state).
  return runId ? <OpenRunTrace key={runId} runId={runId} /> : null;
}

/** The drawer of one run; the router is needed only while a trace is open. */
function OpenRunTrace({ runId }: { runId: string }) {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const close = () =>
    router.replace(withoutTraceHref(pathname ?? "", searchParams?.toString() ?? ""), { scroll: false });
  return <RunTraceDrawer runId={runId} onClose={close} />;
}
