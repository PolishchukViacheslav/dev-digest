/* Placeholders for the PR list: the rows while the list loads (PullsView), and the whole screen while
   the route loads (loading.tsx). No 'use client' and a leaf import of Skeleton, so the
   server-rendered loading.tsx can use them too. */
import { Skeleton } from "@devdigest/ui/primitives/Skeleton";
import { SKELETON_ROWS } from "../../constants";
import { s } from "./styles";

const ROW_KEYS = Array.from({ length: SKELETON_ROWS }, (_, i) => `row-${i}`);

export function PullRowsSkeleton() {
  return (
    <div style={s.loadingStack}>
      {ROW_KEYS.map((key) => (
        <Skeleton key={key} height={28} />
      ))}
    </div>
  );
}

export function PullsSkeleton() {
  return (
    <>
      <div style={s.pageHeader}>
        <div>
          <Skeleton height={28} width={220} />
          <Skeleton height={14} width={180} style={s.subtitleSkeleton} />
        </div>
      </div>
      <div style={s.tableCard}>
        <PullRowsSkeleton />
      </div>
    </>
  );
}
