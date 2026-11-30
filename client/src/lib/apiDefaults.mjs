/* apiDefaults.mjs — the API base URL when NEXT_PUBLIC_API_BASE is unset (the local ./scripts/dev.sh
   setup). Plain JS so that next.config.mjs, which runs before the app is compiled, and src/lib/env.ts
   share this one copy. */

/** Default base URL of the Fastify API. */
export const DEFAULT_API_BASE = "http://localhost:3001";
