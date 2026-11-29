import { redirect } from "next/navigation";

/* Route: /repos/:repoId — a repo's home is its pull request list. */
export default async function RepoIndexPage({ params }: { params: Promise<{ repoId: string }> }) {
  const { repoId } = await params;
  redirect(`/repos/${encodeURIComponent(repoId)}/pulls`);
}
