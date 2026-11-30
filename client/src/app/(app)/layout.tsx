import { AppShell } from "@/components/AppShell/AppShell";

/* Layout of every screen with the app shell (sidebar, top bar, command palette). The route group
   changes no URL. Being a layout, the shell stays mounted across navigations instead of remounting
   with each page; pages set its breadcrumb with usePageCrumb. /onboarding sits outside the group:
   it is a full-screen form with no shell. */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
