# deprecation-policy

Flag removals that skip deprecation: a route, field or parameter must first be marked deprecated and keep working for at least one release before it is deleted. A silent removal is CRITICAL; a deprecation without a replacement or removal date is a WARNING.

## Rules
- Deprecate before you delete: keep the old route/field working, mark it (`@deprecated` JSDoc on the Zod field, `Deprecation` + `Link: rel="successor-version"` headers on the route, a note in the changelog/PR), and name the replacement.
- State when it goes away (version or date). "Deprecated" with no removal plan never gets cleaned up.
- The replacement must exist in the same release, so callers can migrate before the removal.
- Log or count calls to deprecated routes, so you know when it is safe to remove them.

## Good
```ts
export const User = z.object({
  /** @deprecated since 1.4 — use `has_avatar`. Removed in 2.0. */
  avatar: z.string().nullable(),
  has_avatar: z.boolean(),
});
```

## Bad
```ts
export const User = z.object({
  has_avatar: z.boolean(), // avatar deleted in the same PR that introduced its replacement
});
```
