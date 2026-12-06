import { safeUrlTransform } from "@/vendor/ui/primitives/Markdown";

/** Protocol-relative (`//host`, `/\host`) targets would leave the app for another origin: refused on top of the kit's scheme allow-list. */
const PROTOCOL_RELATIVE = /^[/\\]{2}/;

export function docUrlTransform(url: string): string {
  return PROTOCOL_RELATIVE.test(url.trim()) ? "" : safeUrlTransform(url);
}
