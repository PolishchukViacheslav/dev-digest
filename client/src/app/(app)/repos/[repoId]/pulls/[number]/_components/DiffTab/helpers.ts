import type { FindingRecord, PrFile, ReviewRecord, SmartDiff, SmartDiffRole } from "@devdigest/shared";
import { ROLE_ORDER, RULES } from "./constants";

/** Pure: path → role. First matching rule in RULES wins; everything else is core. */
export function classifyFile(path: string): SmartDiffRole {
  const segments = path.split("/");
  const base = segments[segments.length - 1] ?? path;
  for (const rule of RULES) if (rule.test(path, base, segments)) return rule.role;
  return "core";
}

export interface SmartGroup {
  role: SmartDiffRole;
  files: PrFile[];
}

function bucket(
  files: PrFile[],
  order: readonly SmartDiffRole[],
  roleOf: (path: string) => SmartDiffRole,
): SmartGroup[] {
  const byRole = new Map<SmartDiffRole, PrFile[]>(order.map((r) => [r, []]));
  for (const f of files) byRole.get(roleOf(f.path))?.push(f);
  return order.map((role) => ({ role, files: byRole.get(role) ?? [] }));
}

/** Files grouped in the fixed role order by the local classifier; GitHub order is kept inside a group. */
export function groupFiles(files: PrFile[]): SmartGroup[] {
  return bucket(files, ROLE_ORDER, classifyFile);
}

/**
 * Groups from the server's smart diff: its group order and its role per path. The
 * files and their order come from `files` (the PR detail, GitHub order), so a stale
 * response never drops a file: a path it doesn't know is classified locally.
 * Without a response (loading or failed) the local classifier groups everything.
 */
export function groupFilesBySmartDiff(files: PrFile[], smartDiff: SmartDiff | undefined): SmartGroup[] {
  if (!smartDiff) return groupFiles(files);
  const roleByPath = new Map<string, SmartDiffRole>();
  for (const g of smartDiff.groups) for (const f of g.files) roleByPath.set(f.path, g.role);
  const order = [...new Set<SmartDiffRole>([...smartDiff.groups.map((g) => g.role), ...ROLE_ORDER])];
  return bucket(files, order, (path) => roleByPath.get(path) ?? classifyFile(path));
}

/**
 * Findings of the latest review of each agent, keyed by file path. Same rule as the
 * server (`server/src/modules/smart-diff/domain.ts`): only `kind === "review"` rows count,
 * and reviews without an agent (`agent_id` null) share one bucket.
 */
export function findingsByFile(reviews: ReviewRecord[] | undefined): Map<string, FindingRecord[]> {
  const latest = new Map<string | null, ReviewRecord>();
  for (const r of reviews ?? []) {
    if (r.kind !== "review") continue;
    const key = r.agent_id;
    const prev = latest.get(key);
    if (!prev || r.created_at > prev.created_at) latest.set(key, r);
  }
  const out = new Map<string, FindingRecord[]>();
  for (const r of latest.values()) {
    for (const f of r.findings) {
      const list = out.get(f.file) ?? [];
      list.push(f);
      out.set(f.file, list);
    }
  }
  return out;
}
