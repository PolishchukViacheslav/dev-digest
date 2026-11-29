# response-schema

Flag changes to the shape of an existing response: a field removed, renamed, retyped, made nullable or optional, or an enum value removed. Readers of that field break or silently get `undefined` — mark it CRITICAL and name the field and the type before → after.

## Rules
- Diff the Zod response contract (and the mapper that fills it) before vs after. Renaming `created` → `created_at` is a removal plus an addition for every reader.
- Replacing a field with a "better" one (`avatar: string | null` → `has_avatar: boolean`) is still a removal: keep the old field until callers migrate.
- Making a field nullable or optional, or narrowing an enum, breaks readers that assumed a value.
- Adding a new optional field is safe; adding a new required field to a REQUEST is not (see `breaking-change`).
- `server/src/vendor/shared` and `client/src/vendor/shared` must change together; a contract edited in one copy only is a WARNING even if the server compiles.

## Good
```ts
export const User = z.object({
  // ...
  /** @deprecated since 1.4 — use has_avatar / avatar_url. Removed in 2.0. */
  avatar: z.string().nullable(),          // kept for existing readers
  has_avatar: z.boolean(),                // new, additive
});
```

## Bad
```ts
export const User = z.object({
  // ...
  has_avatar: z.boolean(),           // avatar removed — client reads u.avatar → undefined
  created_at: z.string(),            // created renamed — "joined 2y ago" label breaks
});
```
