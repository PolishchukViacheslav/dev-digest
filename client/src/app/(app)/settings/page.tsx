import { redirect } from "next/navigation";
import { SETTINGS_ITEM } from "@devdigest/ui/nav";

/* Route: /settings — no index screen; open the first section. */
export default function SettingsIndexPage() {
  redirect(SETTINGS_ITEM.href);
}
