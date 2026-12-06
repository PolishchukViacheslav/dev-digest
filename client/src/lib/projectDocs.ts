/** Documents whose repo-relative path contains `query`, ignoring case. A blank query keeps all. */
export function filterDocsByPath<T extends { path: string }>(docs: readonly T[], query: string): T[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...docs];
  return docs.filter((d) => d.path.toLowerCase().includes(needle));
}
