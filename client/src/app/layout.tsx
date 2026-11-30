import type { Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages } from "next-intl/server";
import { CLIENT_NAMESPACES } from "@/i18n/clientNamespaces";
import "./globals.css";
import { Providers } from "@/lib/Providers";
import { themeNoFlashScript } from "@/lib/themeScript";

export const metadata: Metadata = {
  // Pages set a title ("Pull Requests", "PR #482"); the tab reads "PR #482 · DevDigest".
  title: { default: "DevDigest", template: "%s · DevDigest" },
  description: "Local-first AI PR review tool",
  // A local tool: nothing here is meant for search engines.
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  const messages = await getMessages();
  // Only the namespaces client components use reach the browser (see clientNamespaces.ts).
  const clientMessages = Object.fromEntries(CLIENT_NAMESPACES.map((ns) => [ns, messages[ns] ?? {}]));
  return (
    <html lang={locale} data-theme="dark" data-density="regular" suppressHydrationWarning>
      <head>
        {/* set theme before paint to avoid FOUC */}
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: static script defined in lib/themeScript.ts, no user input */}
        <script dangerouslySetInnerHTML={{ __html: themeNoFlashScript }} />
      </head>
      {/* suppressHydrationWarning: browser extensions (Grammarly, translators, …)
          inject attributes like data-gr-ext-installed onto <body> before React
          hydrates. This suppresses ONLY this element's own attribute mismatch
          (one level deep) — real mismatches in descendants are still reported. */}
      <body suppressHydrationWarning>
        {/* No Suspense boundary here: it would hide the whole app (and reset the
            QueryClient) whenever anything suspends. Boundaries go next to the code that
            needs one; today no static route reads useSearchParams. */}
        <NextIntlClientProvider locale={locale} messages={clientMessages}>
          <Providers>{children}</Providers>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
