// Reads message files from disk at request time: server only (a client import fails the build).
import "server-only";
import { getRequestConfig } from "next-intl/server";
import type { AbstractIntlMessages } from "next-intl";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * i18n config (next-intl, single locale `en`, no locale routing).
 *
 * Messages are split per feature namespace under `messages/<locale>/<ns>.json`
 * and merged here into `{ [ns]: {...} }`. Feature agents add their own
 * `messages/en/<feature>.json` without touching shared code — no contention.
 * Use it via `useTranslations("<ns>")` (client) or `getTranslations("<ns>")`.
 */
export const LOCALE = "en";

/** Messages per locale, read once per process in production (the files don't change there). */
const loaded = new Map<string, AbstractIntlMessages>();

/**
 * All `messages/<locale>/*.json` files as `{ [namespace]: messages }`. Dev reads the files on every
 * request, so edits show up without a restart. The path is relative to the working directory, so
 * the server must start in client/ (`output: "standalone"` would also need the files copied).
 */
export function loadMessages(locale: string): AbstractIntlMessages {
  const cached = loaded.get(locale);
  if (cached) return cached;
  const dir = join(process.cwd(), "messages", locale);
  const messages: Record<string, AbstractIntlMessages> = {};
  for (const file of readdirSync(dir)) {
    if (!file.endsWith(".json")) continue;
    const ns = file.replace(/\.json$/, "");
    messages[ns] = JSON.parse(readFileSync(join(dir, file), "utf8")) as AbstractIntlMessages;
  }
  if (process.env.NODE_ENV === "production") loaded.set(locale, messages);
  return messages;
}

export default getRequestConfig(async () => ({
  locale: LOCALE,
  messages: loadMessages(LOCALE),
}));
