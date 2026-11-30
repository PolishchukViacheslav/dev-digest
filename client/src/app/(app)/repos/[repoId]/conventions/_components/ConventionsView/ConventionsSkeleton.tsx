/* ConventionsSkeleton — placeholder for the Conventions screen, shown by the route's loading.tsx and
   by the view while the candidates load. No 'use client' and a leaf import of Skeleton, so the
   server-rendered loading.tsx can use it too. */
import { Skeleton } from "@devdigest/ui/primitives/Skeleton";
import { s } from "./styles";

export function ConventionsSkeleton() {
  return (
    <div style={s.page}>
      <Skeleton height={32} width={360} />
      <Skeleton height={160} />
      <Skeleton height={160} />
    </div>
  );
}
