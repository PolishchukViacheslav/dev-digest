/** Pure helpers for the project document picker. */
import type { InheritedDoc, ProjectDoc, Repo } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import { safeUrlTransform } from "@/vendor/ui/primitives/Markdown";
import type { SaveError } from "./types";

/** The repo with the latest `last_polled_at` (never synced counts as oldest); the first one on a tie. */
export function defaultRepoId(repos: readonly Pick<Repo, "id" | "last_polled_at">[]): string | null {
  let best: (typeof repos)[number] | undefined;
  let bestTime = Number.NEGATIVE_INFINITY;
  for (const repo of repos) {
    const time = repo.last_polled_at ? Date.parse(repo.last_polled_at) : Number.NEGATIVE_INFINITY;
    if (!best || time > bestTime) {
      best = repo;
      bestTime = Number.isNaN(time) ? Number.NEGATIVE_INFINITY : time;
    }
  }
  return best?.id ?? null;
}

/** `list` with the item at `from` moved to `to` (clamped to the list). */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  if (from < 0 || from >= next.length) return next;
  const [item] = next.splice(from, 1);
  if (item === undefined) return next;
  next.splice(Math.max(0, Math.min(to, next.length)), 0, item);
  return next;
}

/** Documents not attached yet whose path contains `query` (case-insensitive), in list order. */
export function filterAvailable(
  docs: readonly ProjectDoc[],
  attached: ReadonlySet<string>,
  query: string,
): ProjectDoc[] {
  const q = query.trim().toLowerCase();
  return docs.filter((d) => !attached.has(d.path) && (!q || d.path.toLowerCase().includes(q)));
}

/** A document the agent can actually read: listed in the repo and readable. */
export function isAttachable(doc: ProjectDoc): boolean {
  return doc.status === "ok";
}

/**
 * Tokens the injected block holds: attached documents plus inherited ones, each path once, and only
 * those present and readable in the selected repo.
 */
export function totalTokens(
  docs: readonly ProjectDoc[],
  attached: readonly string[],
  inherited: readonly InheritedDoc[],
): number {
  const byPath = new Map(docs.map((d) => [d.path, d]));
  const seen = new Set<string>();
  let total = 0;
  for (const path of [...attached, ...inherited.map((i) => i.path)]) {
    if (seen.has(path)) continue;
    seen.add(path);
    const doc = byPath.get(path);
    if (doc && isAttachable(doc)) total += doc.tokens ?? 0;
  }
  return total;
}

/** What a failed attach request tells the user; `null` when there is no error. */
export function toSaveError(error: unknown): SaveError | null {
  if (!error) return null;
  const details = error instanceof ApiError ? error.details : undefined;
  const raw = details && typeof details === "object" ? (details as { paths?: unknown }).paths : undefined;
  const reasons: SaveError["reasons"] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (item && typeof item === "object") {
        const { path, reason } = item as { path?: unknown; reason?: unknown };
        if (typeof path === "string" && typeof reason === "string") reasons.push({ path, reason });
      }
    }
  }
  return { reasons };
}

/** Protocol-relative (`//host`, `/\\host`) targets would leave the app for another origin: refused on top of the kit's scheme allow-list. */
const PROTOCOL_RELATIVE = /^[/\\]{2}/;

/** Link and image targets inside a document: http(s), mailto and relative only. */
export function docUrlTransform(url: string): string {
  return PROTOCOL_RELATIVE.test(url.trim()) ? "" : safeUrlTransform(url);
}
