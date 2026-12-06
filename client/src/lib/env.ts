/* env.ts — the only module in src/ that reads process.env (react-frontend-architecture CNS: one env module).
   NEXT_PUBLIC_* values are inlined by Next at build time, so they must be read with static dot access.
   next.config.mjs keeps its own copy of the default because it runs before the app is compiled. */

declare global {
  namespace NodeJS {
    interface ProcessEnv {
      /** Base URL of the Fastify API. */
      readonly NEXT_PUBLIC_API_BASE?: string;
    }
  }
}

/** Default API base when NEXT_PUBLIC_API_BASE is not set (local `./scripts/dev.sh` setup). */
const DEFAULT_API_BASE = "http://localhost:3001";

export const API_BASE: string = process.env.NEXT_PUBLIC_API_BASE ?? DEFAULT_API_BASE;
