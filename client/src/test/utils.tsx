/* Shared test helpers. `renderWithProviders` wraps a UI in the same providers the app
   uses (a fresh QueryClient with the app's error policy and retries off, next-intl with
   every real message namespace, the toast region), so components can run real hooks. */
import type React from "react";
import { render, type RenderOptions } from "@testing-library/react";
import { type QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type AbstractIntlMessages, NextIntlClientProvider } from "next-intl";
import { createQueryClient } from "@/lib/queryClient";
import { ToastProvider } from "@/lib/ToastProvider/ToastProvider";

declare global {
  interface ImportMeta {
    /** Vite's glob import (vitest runs on Vite). Declared here instead of pulling in all of
     *  `vite/client`, whose globals (import.meta.env, asset modules) don't exist in Next. */
    glob<T>(pattern: string, options: { eager: true; import: "default" }): Record<string, T>;
  }
}

/** All `messages/en/<ns>.json` files merged into `{ [ns]: {...} }`, as `src/i18n/request.ts` does. */
function loadMessages(): AbstractIntlMessages {
  const files = import.meta.glob<AbstractIntlMessages>("../../messages/en/*.json", {
    eager: true,
    import: "default",
  });
  const messages: Record<string, AbstractIntlMessages> = {};
  for (const [path, namespace] of Object.entries(files)) {
    messages[path.replace(/^.*\/(.+)\.json$/, "$1")] = namespace;
  }
  return messages;
}

export const testMessages = loadMessages();

/** The app gets its time zone from the server's next-intl config; tests pin one, so formatted dates
 *  don't depend on the machine (and next-intl doesn't warn about a missing time zone). */
export const TEST_TIME_ZONE = "UTC";

/** The app's QueryClient (same error toasts) without retries, so failures surface at once. */
export function createTestQueryClient(): QueryClient {
  return createQueryClient({ retry: false, gcTime: Number.POSITIVE_INFINITY });
}

export function renderWithProviders(
  ui: React.ReactElement,
  { queryClient = createTestQueryClient(), ...options }: RenderOptions & { queryClient?: QueryClient } = {},
) {
  return {
    queryClient,
    ...render(ui, {
      wrapper: ({ children }) => (
        <QueryClientProvider client={queryClient}>
          <NextIntlClientProvider locale="en" timeZone={TEST_TIME_ZONE} messages={testMessages}>
            <ToastProvider>{children}</ToastProvider>
          </NextIntlClientProvider>
        </QueryClientProvider>
      ),
      ...options,
    }),
  };
}

/** A `fetch` Response with a JSON body. */
export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}
