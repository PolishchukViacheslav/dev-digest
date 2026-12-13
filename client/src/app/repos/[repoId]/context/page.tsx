import { Suspense } from "react";
import { ProjectContextScreen } from "./_components/ProjectContextScreen";

/* Route: /repos/:repoId/context. Thin server entry: the repository's documents and a read-only
   preview of the selected one (kept in `?doc=`, hence the Suspense boundary) live in the client screen. */
export default async function ProjectContextPage({ params }: { params: Promise<{ repoId: string }> }) {
  const { repoId } = await params;
  return (
    <Suspense>
      <ProjectContextScreen repoId={repoId} />
    </Suspense>
  );
}
