/* env.ts — the only module in src/ that reads process.env (react-frontend-architecture CNS: one env module).
   NEXT_PUBLIC_* values are inlined by Next at build time, so they must be read with static dot access.
   The default lives in apiDefaults.mjs, shared with next.config.mjs (which builds the CSP from it). */
import { DEFAULT_API_BASE } from "./apiDefaults.mjs";

declare global {
  namespace NodeJS {
    interface ProcessEnv {
      /** Base URL of the Fastify API. */
      readonly NEXT_PUBLIC_API_BASE?: string;
    }
  }
}

export const API_BASE: string = process.env.NEXT_PUBLIC_API_BASE ?? DEFAULT_API_BASE;
