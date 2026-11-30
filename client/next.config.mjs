import createNextIntlPlugin from "next-intl/plugin";
import { DEFAULT_API_BASE } from "./src/lib/apiDefaults.mjs";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

// Read when this config loads: `next build` bakes it into the CSP (as NEXT_PUBLIC_* values are
// inlined into the bundle), so pointing the UI at another API needs a rebuild; `next dev` reads it
// on start.
const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? DEFAULT_API_BASE;
const isDev = process.env.NODE_ENV !== "production";
// Next's dev server sets PORT (from `-p`) before it loads this config.
const DEV_PORT = process.env.PORT ?? "3000";

/**
 * S4 (security hardening) — the page renders untrusted markdown
 * (LLM rationale, PR comments, repo docs). `img-src` and `connect-src` close
 * the channel an injected `<img>`/fetch would use to send data off-box.
 *
 * `script-src`/`style-src` are deliberately not restricted here: Next's dev
 * server needs `'unsafe-eval'` and mermaid injects inline styles, so a strict
 * script policy needs nonces and is a separate change. Mind that `./scripts/dev.sh`
 * runs `next dev`, so the dev policy below is the one users get day to day.
 */
const csp = [
  "default-src 'self'",
  "img-src 'self' data: blob:",
  // In dev, Next's HMR WebSocket — to this dev server only. A bare `ws:` would let an injected
  // script open a socket to any host and send the page off-box.
  `connect-src 'self' ${API_BASE}${isDev ? ` ws://localhost:${DEV_PORT} ws://127.0.0.1:${DEV_PORT}` : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  // Keep inline/eval scripts working (see above) while still pinning origin.
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
].join("; ");

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // No `X-Powered-By: Next.js` header.
  poweredByHeader: false,
  // `@devdigest/shared` is TS source that imports its own files with NodeNext-style `.js` specifiers
  // (`./contracts/findings.js`). tsc and Vite map those to `.ts`; webpack needs extensionAlias, or any
  // value import from the package fails with "Module not found" (500 on the importing route).
  webpack(config) {
    config.resolve.extensionAlias = {
      ...config.resolve.extensionAlias,
      ".js": [".ts", ".tsx", ".js"],
    };
    return config;
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          // No window reference to or from a cross-origin window (every opened link is noopener already).
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          // The UI needs none of these device APIs.
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
          },
        ],
      },
    ];
  },
};

export default withNextIntl(nextConfig);
