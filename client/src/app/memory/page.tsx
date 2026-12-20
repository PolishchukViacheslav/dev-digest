import type { Metadata } from "next";
import { Suspense } from "react";
import { MemoryView } from "./_components/MemoryView/MemoryView";

/* Route: /memory. Thin server entry: the memory browser keeps its filters and query in the URL, so the
   client view sits under a Suspense boundary (useSearchParams). */
export const metadata: Metadata = { title: "Memory — DevDigest" };

export default function MemoryPage() {
  return (
    <Suspense>
      <MemoryView />
    </Suspense>
  );
}
