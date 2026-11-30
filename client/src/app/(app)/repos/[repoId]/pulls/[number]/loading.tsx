import { PrDetailSkeleton } from "./_components/PrDetailSkeleton";

/* Shown inside the shell the moment a PR link is clicked, until the page arrives. */
export default function PrDetailLoading() {
  return <PrDetailSkeleton />;
}
