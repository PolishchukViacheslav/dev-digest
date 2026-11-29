import { ConventionsScreen } from "./_components/ConventionsScreen";

/* Route: /repos/:repoId/conventions. Thin server entry: extract house rules from the repo,
   decide each candidate, and turn the accepted ones into skills — all in the client screen. */
export default async function ConventionsPage({ params }: { params: Promise<{ repoId: string }> }) {
  const { repoId } = await params;
  return <ConventionsScreen repoId={repoId} />;
}
