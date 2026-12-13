import type { BlastDownstreamEntry, BlastRadiusResponse, RankedBlastCaller } from '@devdigest/shared';
import type { BlastResult } from '../repo-intel/types.js';

/**
 * Pure mapping of the repo-intel facade's flat `BlastResult` into the grouped
 * `BlastRadiusResponse`. No I/O, no model: numbers and the summary line are
 * computed. The per-symbol caller limit lives ONLY in the repo-intel facade;
 * nothing is capped here.
 *
 * Endpoint/cron attribution is per FILE (index granularity): a group gets the
 * facts of its own caller files, which the facade already widened to files that
 * import them within `BFS_DEPTH` hops. That can over-approximate (a file that
 * imports the caller but never reaches the symbol), so read it as "may affect".
 */

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function sortedUnique(values: Iterable<string>): string[] {
  return [...new Set(values)].sort(byText);
}

export function buildBlastRadius(result: BlastResult): BlastRadiusResponse {
  const changed_symbols = result.changedSymbols.map((s) => ({
    name: s.name,
    file: s.file,
    kind: s.kind,
  }));

  // Declaring files per symbol name (A2: equal names in two files share one row).
  const declaringFiles = new Map<string, string[]>();
  for (const s of result.changedSymbols) {
    const files = declaringFiles.get(s.name);
    if (!files) declaringFiles.set(s.name, [s.file]);
    else if (!files.includes(s.file)) files.push(s.file);
  }

  // Group callers by the changed symbol they reach.
  const groups = new Map<string, RankedBlastCaller[]>();
  const seen = new Set<string>();
  for (const c of result.callers) {
    const decl = declaringFiles.get(c.viaSymbol);
    if (!decl) continue; // unknown symbol
    if (decl.includes(c.file)) continue; // a file's own use of its symbol is not downstream
    const key = `${c.viaSymbol}|${c.file}|${c.line}|${c.symbol}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const arr = groups.get(c.viaSymbol);
    const facts = result.factsByFile?.[c.file];
    const caller: RankedBlastCaller = {
      name: c.symbol,
      file: c.file,
      line: c.line,
      rank: c.rank,
      endpoints: sortedUnique(new Set(facts?.endpoints ?? [])),
      crons: sortedUnique(new Set(facts?.crons ?? [])),
    };
    if (arr) arr.push(caller);
    else groups.set(c.viaSymbol, [caller]);
  }

  const downstream: BlastDownstreamEntry[] = [];
  const allEndpoints = new Set<string>();
  const allCrons = new Set<string>();
  let callerTotal = 0;
  for (const [symbol, callers] of groups) {
    callers.sort((a, b) => b.rank - a.rank || byText(a.file, b.file) || a.line - b.line);
    const endpoints = new Set<string>();
    const crons = new Set<string>();
    for (const file of new Set(callers.map((c) => c.file))) {
      const facts = result.factsByFile?.[file];
      if (!facts) continue;
      for (const e of facts.endpoints) endpoints.add(e);
      for (const c of facts.crons) crons.add(c);
    }
    for (const e of endpoints) allEndpoints.add(e);
    for (const c of crons) allCrons.add(c);
    callerTotal += callers.length;
    downstream.push({
      symbol,
      file: declaringFiles.get(symbol)![0]!,
      rank: Math.max(...callers.map((c) => c.rank)),
      callers,
      endpoints_affected: sortedUnique(endpoints),
      crons_affected: sortedUnique(crons),
    });
  }
  downstream.sort(
    (a, b) => b.rank - a.rank || b.callers.length - a.callers.length || byText(a.symbol, b.symbol),
  );

  const counts = {
    symbols: changed_symbols.length,
    callers: callerTotal,
    endpoints: allEndpoints.size,
    crons: allCrons.size,
  };

  const degraded = result.degraded === true;
  const reason = result.reason ?? (degraded ? 'no_data' : null);
  const base =
    `${counts.symbols} changed symbols · ${counts.callers} callers · ` +
    `${counts.endpoints} endpoints · ${counts.crons} crons`;

  return {
    changed_symbols,
    downstream,
    counts,
    summary: degraded ? `${base} · index incomplete (${reason})` : base,
    degraded,
    reason,
    indexed_sha: result.indexedSha || null,
  };
}
