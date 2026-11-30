import { HomeView } from "./_components/HomeView/HomeView";

/* Route: / — sends the user to the active repo's PR list, or offers onboarding when there is no
   repo. The redirect needs the repo list (client data) and the last picked repo (localStorage),
   so it happens in the client view. */
export default function HomePage() {
  return <HomeView />;
}
