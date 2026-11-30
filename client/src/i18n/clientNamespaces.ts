/* clientNamespaces.ts — the message namespaces client components read (useTranslations). The root
   layout sends only these to the browser: the other files in messages/en belong to future
   milestones (blast, brief, ci, eval…) and would only add weight to every document.
   clientNamespaces.test.ts fails when a component starts using a namespace missing here. */

export const CLIENT_NAMESPACES = [
  "agents",
  "common",
  "conventions",
  "intent",
  "prReview",
  "runs",
  "settings",
  "shell",
  "skills",
] as const satisfies readonly (keyof IntlMessages)[];
