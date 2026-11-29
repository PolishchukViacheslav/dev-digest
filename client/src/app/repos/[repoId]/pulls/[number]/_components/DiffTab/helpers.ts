import type { FindingRecord, PrFile, ReviewRecord } from "@devdigest/shared";
import { ROLE_ORDER, RULES, type SmartDiffRole } from "./constants";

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

/** Files grouped in the fixed role order; GitHub order is kept inside a group. */
export function groupFiles(files: PrFile[]): SmartGroup[] {
  const byRole = new Map<SmartDiffRole, PrFile[]>(ROLE_ORDER.map((r) => [r, []]));
  for (const f of files) byRole.get(classifyFile(f.path))?.push(f);
  return ROLE_ORDER.map((role) => ({ role, files: byRole.get(role) ?? [] }));
}

/** Findings of the latest review of each agent, keyed by file path. */
export function findingsByFile(reviews: ReviewRecord[] | undefined): Map<string, FindingRecord[]> {
  const latest = new Map<string, ReviewRecord>();
  for (const r of reviews ?? []) {
    const key = r.agent_id ?? r.agent_name ?? "none";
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
