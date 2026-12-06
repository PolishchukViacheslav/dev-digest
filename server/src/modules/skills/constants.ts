/** Largest `.md`/`.zip` accepted by POST /skills/import. */
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

/**
 * Request body limit for POST /skills/import. The file arrives base64-encoded
 * (+1/3) inside JSON, so the app-wide 1 MB limit would reject a ~750 KB file
 * with 413 before MAX_IMPORT_BYTES is ever checked.
 */
export const IMPORT_BODY_LIMIT = Math.ceil((MAX_IMPORT_BYTES * 4) / 3) + 64 * 1024;
