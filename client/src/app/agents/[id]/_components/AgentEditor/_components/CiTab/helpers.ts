import type { CiInstallation, CiTarget } from "@devdigest/shared";
import { ACTIVE_STATUSES } from "./constants";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Installations counted in "Active in N repos". */
export function activeInstallCount(installations: readonly CiInstallation[]): number {
  return installations.filter((i) => ACTIVE_STATUSES.includes(i.status)).length;
}

/** What "Update CI config" re-exports: the first outdated installation, else the first one (CI-AC24). */
export function updateTarget(
  installations: readonly CiInstallation[],
): { repo: string; target: CiTarget } | null {
  const pick = installations.find((i) => i.update_available) ?? installations[0];
  return pick ? { repo: pick.repo, target: pick.target_type } : null;
}

/** Age of a timestamp as a unit and a count for the `ago` message: `m`, `h`, `d`, or `now` under a minute. */
export function relativeAge(iso: string, now: number): { unit: "now" | "m" | "h" | "d"; n: number } {
  const ms = now - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < MINUTE) return { unit: "now", n: 0 };
  if (ms < HOUR) return { unit: "m", n: Math.floor(ms / MINUTE) };
  if (ms < DAY) return { unit: "h", n: Math.floor(ms / HOUR) };
  return { unit: "d", n: Math.floor(ms / DAY) };
}
