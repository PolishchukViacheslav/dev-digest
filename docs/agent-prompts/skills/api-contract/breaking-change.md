# breaking-change

Flag every change that makes an existing API call fail: a route removed, renamed or moved; its method changed; a request field renamed, removed or newly required. Mark it CRITICAL and name the old call that breaks.

## Rules
- Compare the route table before and after the diff. A path or method that existed before and is gone now is a breaking change, even if a "replacement" route was added.
- Request bodies: renaming `email` → `email_address`, adding a required field, or tightening validation on an existing field breaks every caller that sends the old shape.
- A breaking change is only acceptable together with a migration path: the old route/field still works (alias) for a deprecation period — see `deprecation-policy`.
- Search the diff and repo context for callers (client `api.*` calls, tests, scripts) that still use the old path or field, and cite them.

## Good
```ts
// New path added; the old one stays as a deprecated alias until the next major.
app.post('/comments', addComment);
app.post('/blog/add-comment', (req, reply) => {
  reply.header('Deprecation', 'true').header('Link', '</comments>; rel="successor-version"');
  return addComment(req, reply);
});
```

## Bad
```ts
// POST /blog/add-comment silently disappears; every existing caller now gets 404.
app.post('/comments', addComment);

// Body field renamed — clients that send { email } now fail validation with 422.
export const SignupInput = z.object({ email_address: z.string().email() });
```
