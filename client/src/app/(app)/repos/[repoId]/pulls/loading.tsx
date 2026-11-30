import { PullsSkeleton } from "./_components/PullsView/PullsSkeleton";

/* Shown inside the shell the moment a link to the PR list is clicked, until the page arrives. */
export default function PullsLoading() {
  return <PullsSkeleton />;
}
