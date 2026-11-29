/* GlobalErrorView — body of global-error.tsx. No providers are mounted there, so the
   copy is read straight from the message file instead of through useTranslations, and
   it uses plain elements instead of @devdigest/ui. */
"use client";

import common from "../../../../messages/en/common.json";
import { s } from "./styles";

export function GlobalErrorView({ onRetry }: { onRetry: () => void }) {
  return (
    <main role="alert" style={s.wrap}>
      <h1 style={s.title}>{common.globalError.title}</h1>
      <p style={s.body}>{common.globalError.body}</p>
      <button type="button" onClick={onRetry} style={s.retry}>
        {common.globalError.retry}
      </button>
    </main>
  );
}
