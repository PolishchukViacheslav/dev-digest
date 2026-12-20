'use client';

/**
 * AgentPerformanceView — component for Agent Performance page.
 * T4: Render period selector, summary cards, agent table, cost breakdown.
 */

export function AgentPerformanceView() {
  // TODO: T4 implementation
  // - useSearchParams for days (7|30|90, default 30)
  // - useGetAgentPerformance(days)
  // - Render header + design subtitle
  // - Render period selector (chips or radio)
  // - Render summary cards: TOTAL RUNS (sparkline), TOTAL COST (delta), AVG ACCEPT RATE (ring), MOST-ACTIVE AGENT
  // - Render comparability caveat when comparable=false
  // - Render agent rows with:
  //   - Cpu icon tile (stable per-agent color from agent_id)
  //   - runs, avg_cost_usd, avg_duration_ms, accept_rate (with denominator)
  //   - Trend arrow against accept_rate_prev
  //   - "View" link to /agents/<id>?tab=stats
  // - Row toggle (click/Enter) shows: "last 5 runs · avg <s>s · $<cost>" + local/CI counts + sparkline
  // - Render "Cost breakdown" section with:
  //   - "By agent" Donut (cost_by_agent)
  //   - "By model" Donut (cost_by_model)
  //   - "Deleted agent" slice when agents with agent_id=null
  //   - Unknown cost note
  return null;
}
