/* NotFoundState — "this thing doesn't exist" message with a link back to a place that
   does. For URLs that can't match anything: the app-wide 404 page, an unknown PR number,
   a deleted agent. Unlike ErrorState it offers no Retry, because retrying won't help. */
"use client";

import Link from "next/link";
import { EmptyState } from "@devdigest/ui";
import { s } from "./styles";

export function NotFoundState({
  title,
  body,
  backHref,
  backLabel,
}: {
  title: string;
  body: string;
  backHref: string;
  backLabel: string;
}) {
  return (
    <EmptyState
      icon="Search"
      title={title}
      body={
        <>
          <p>{body}</p>
          <div style={s.action}>
            <Link href={backHref} style={s.backLink}>
              {backLabel}
            </Link>
          </div>
        </>
      }
    />
  );
}
