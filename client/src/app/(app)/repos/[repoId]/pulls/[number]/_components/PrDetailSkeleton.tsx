/* PrDetailSkeleton — placeholder for the PR detail page: the route's loading.tsx shows it while the
   page loads, and the view shows it while the PR loads. No 'use client' and a leaf import of Skeleton,
   so the server-rendered loading.tsx can use it too. */
import { Skeleton } from "@devdigest/ui/primitives/Skeleton";
import { s } from "../styles";

export function PrDetailSkeleton() {
  return (
    <div style={s.loading}>
      <Skeleton height={28} width={420} />
      <Skeleton height={16} width={300} />
      <Skeleton height={200} />
    </div>
  );
}
