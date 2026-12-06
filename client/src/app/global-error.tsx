/* Last-resort boundary for errors in the root layout itself. It replaces the root
   layout, so it renders its own <html>/<body> and has no providers (no next-intl,
   no theme): see GlobalErrorView. */
"use client";

import "./globals.css";
import { GlobalErrorView } from "./_components/GlobalErrorView/GlobalErrorView";

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en" data-theme="dark">
      <body>
        <GlobalErrorView onRetry={reset} />
      </body>
    </html>
  );
}
