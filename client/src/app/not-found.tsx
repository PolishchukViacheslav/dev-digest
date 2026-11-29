/* App-wide 404: unknown URLs and every notFound() call (an unknown settings section,
   a PR number that isn't a number) render this inside the app shell. */
import { getTranslations } from "next-intl/server";
import { AppShell } from "@/components/app-shell/AppShell";
import { NotFoundState } from "@/components/NotFoundState/NotFoundState";

export default async function NotFound() {
  const t = await getTranslations("common");
  return (
    <AppShell crumb={[{ label: t("notFound.crumb") }]}>
      <NotFoundState title={t("notFound.title")} body={t("notFound.body")} backHref="/" backLabel={t("notFound.back")} />
    </AppShell>
  );
}
