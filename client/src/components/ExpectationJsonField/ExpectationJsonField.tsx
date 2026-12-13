/* ExpectationJsonField — labelled JSON textarea for a case expectation. Reports the parsed
   expectation, or null while the text is not valid. The parent owns "initial": remount (key) to reset,
   and start from `parseExpectationJson(formatExpectation(initial))` so a draft that is invalid from the
   start (line < 1) keeps Save disabled. */
"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Badge, FormField, Textarea } from "@devdigest/ui";
import type { EvalExpectation, EvalExpectationDraft } from "@devdigest/shared";
import { formatExpectation, parseExpectationJson } from "./helpers";

type ExpectationJsonFieldProps = {
  initial: EvalExpectation | EvalExpectationDraft;
  onChange: (parsed: EvalExpectation | null) => void;
};

export function ExpectationJsonField({ initial, onChange }: ExpectationJsonFieldProps) {
  const t = useTranslations("eval.preview.expectation");
  const [text, setText] = useState(() => formatExpectation(initial));
  const result = parseExpectationJson(text);

  function handleChange(next: string) {
    setText(next);
    const r = parseExpectationJson(next);
    onChange(r.ok ? r.value : null);
  }

  const issue = result.ok
    ? undefined
    : result.reason === "syntax"
      ? t("notJson")
      : t("issueAt", { path: result.path || t("root"), message: result.message });

  return (
    <FormField
      label={t("label")}
      hint={issue}
      right={
        result.ok ? (
          <Badge color="var(--ok)" bg="var(--ok-bg)">
            {t("valid")}
          </Badge>
        ) : (
          <Badge color="var(--crit)" bg="var(--crit-bg)">
            {t("invalid")}
          </Badge>
        )
      }
    >
      <Textarea mono rows={9} value={text} onChange={handleChange} aria-invalid={!result.ok} spellCheck={false} />
    </FormField>
  );
}
