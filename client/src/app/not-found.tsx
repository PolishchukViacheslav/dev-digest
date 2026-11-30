/* App-wide 404 for URLs that match no route. It renders outside the (app) layout, so it brings its
   own shell. notFound() calls from pages render (app)/not-found.tsx instead. */
import { getTranslations } from "next-intl/server";
import { AppShell } from "@/components/AppShell/AppShell";
import { PageCrumb } from "@/components/AppShell/PageCrumb";
import { NotFoundState } from "@/components/NotFoundState/NotFoundState";
import { routes } from "@/lib/routes";

export default async function NotFound() {
  const t = await getTranslations("common");
  return (
    <AppShell>
      <PageCrumb crumb={[{ label: t("notFound.crumb") }]} />
      <NotFoundState
        title={t("notFound.title")}
        body={t("notFound.body")}
        backHref={routes.home()}
        backLabel={t("notFound.back")}
      />
    </AppShell>
  );
}
