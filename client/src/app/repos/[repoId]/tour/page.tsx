import { OnboardingTourScreen } from "./_components/OnboardingTourScreen";

/* Route: /repos/:repoId/tour. Thin server entry; the tour itself lives in the client screen. */
export default async function OnboardingTourPage({ params }: { params: Promise<{ repoId: string }> }) {
  const { repoId } = await params;
  return <OnboardingTourScreen repoId={repoId} />;
}
