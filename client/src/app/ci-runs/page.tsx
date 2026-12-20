import { Suspense } from "react";
import { CiRunsView } from "./_components/CiRunsView/CiRunsView";

export default function CiRunsPage() {
  return (
    <Suspense fallback={<div>Loading CI runs...</div>}>
      <CiRunsView />
    </Suspense>
  );
}
