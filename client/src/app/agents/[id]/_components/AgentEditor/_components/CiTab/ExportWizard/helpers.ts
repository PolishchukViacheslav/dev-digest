import { CiTarget } from "@devdigest/shared";
import { ApiError } from "@/lib/api";

const KB = 1024;
const MB = KB * 1024;

/** File size for the Preview list: `512 B`, `12.3 KB`, `1.2 MB`. */
export function formatBytes(bytes: number): string {
  if (bytes < KB) return `${bytes} B`;
  if (bytes < MB) return `${(bytes / KB).toFixed(1)} KB`;
  return `${(bytes / MB).toFixed(1)} MB`;
}

/** The zip's file name, like the server's `devdigest-ci-<agent-slug>.zip`. */
export function zipFileName(agentName: string): string {
  const slug = agentName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return `devdigest-ci-${slug || "agent"}.zip`;
}

/** Hands a downloaded blob to the browser as a file. */
export function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** The agent and target already installed on the repository, from a 409 `ci_repo_taken` (CI-AC7). */
export function repoTakenDetails(error: unknown): { agent: string; target: CiTarget } | null {
  if (!(error instanceof ApiError) || error.code !== "ci_repo_taken") return null;
  const { agent_name: agent, target } = (error.details ?? {}) as { agent_name?: unknown; target?: unknown };
  const parsed = CiTarget.safeParse(target);
  return typeof agent === "string" && parsed.success ? { agent, target: parsed.data } : null;
}
