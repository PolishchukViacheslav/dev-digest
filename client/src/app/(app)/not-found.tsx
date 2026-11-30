/* 404 inside the shell: every notFound() call under the (app) layout (an unknown settings
   section, a PR number that isn't a number) renders this. Unknown URLs that match no route
   render the root not-found.tsx instead. */
import { getTranslations } from "next-intl/server";
import { PageCrumb } from "@/components/AppShell/PageCrumb";
import { NotFoundState } from "@/components/NotFoundState/NotFoundState";
import { routes } from "@/lib/routes";

export default async function NotFound() {
  const t = await getTranslations("common");
  return (
    <>
      <PageCrumb crumb={[{ label: t("notFound.crumb") }]} />
      <NotFoundState
        title={t("notFound.title")}
        body={t("notFound.body")}
        backHref={routes.home()}
        backLabel={t("notFound.back")}
      />
    </>
  );
}
