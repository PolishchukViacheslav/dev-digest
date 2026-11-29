# semver-discipline

Decide which version bump the contract change requires and flag a mismatch: a breaking change needs a MAJOR bump (or a new versioned route), an additive change a MINOR, a fix with no contract effect a PATCH. Flag a breaking change shipped without a major bump or versioned path as WARNING (CRITICAL is already raised by `breaking-change`).

## Rules
- MAJOR: removing/renaming a route, field or enum value; changing a type; making a field required in a request; changing the status code of an existing outcome.
- MINOR: new route, new optional request field, new response field, new enum value that readers can ignore.
- PATCH: behaviour fix that keeps every request/response shape and status code.
- If the project has no explicit API version, a breaking change must go behind a new path (`/v2/...`) or keep the old shape alongside the new one. Say which option fits.
- In the finding, state the required bump and why ("renames a response field → MAJOR").

## Good
```text
feat(api)!: move comment routes under /comments

BREAKING CHANGE: POST /blog/add-comment is deprecated, removed in v2.0.0.
Use POST /comments. Both work in v1.x.
```

## Bad
```text
refactor(comments): tidy comment routes
// renames `created` and removes POST /blog/add-comment —
// shipped as a "refactor" patch with no BREAKING CHANGE note and no version bump
```
