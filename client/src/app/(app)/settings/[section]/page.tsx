import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { SETTINGS_SECTIONS } from "@devdigest/ui/nav";
import type { SectionKey } from "./_components/SettingsView/constants";
import { SettingsView } from "./_components/SettingsView/SettingsView";

/* Route: /settings/:section. Thin route entry — the view, its section panels,
   styles, constants and i18n are colocated under _components/SettingsView.
   The sections are known up front, so each is prerendered at build time and any
   other section is a 404. */
type Props = { params: Promise<{ section: string }> };

export const dynamicParams = false;

export function generateStaticParams(): { section: SectionKey }[] {
  return SETTINGS_SECTIONS.map(({ key }) => ({ section: key }));
}

function toSection(raw: string): (typeof SETTINGS_SECTIONS)[number] | undefined {
  return SETTINGS_SECTIONS.find((sec) => sec.key === raw);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { section } = await params;
  const t = await getTranslations("settings");
  const current = toSection(section);
  return { title: current ? t("metaTitle", { section: current.label }) : t("title") };
}

export default async function SettingsPage({ params }: Props) {
  const { section } = await params;
  const current = toSection(section);
  if (!current) notFound();
  return <SettingsView section={current.key} />;
}
