/* ExpectationJsonField — labelled JSON textarea for a case expectation, controlled by the parent. Shows a
   "valid JSON" / "invalid JSON" badge and the first problem; the parent parses the same text with
   `parseExpectationJson` to get the value. Start from `formatExpectation(initial)`. */
"use client";

import type React from "react";
import { useTranslations } from "next-intl";
import { Badge, FormField, Textarea } from "@devdigest/ui";
import { parseExpectationJson } from "./helpers";
import { s } from "./styles";

type ExpectationJsonFieldProps = {
  text: string;
  onTextChange: (text: string) => void;
  /** Field label; defaults to "Expectation (JSON)". */
  label?: string;
  /** Extra control shown next to the badge (e.g. "+ Finding skeleton"). */
  action?: React.ReactNode;
  rows?: number;
};

export function ExpectationJsonField({ text, onTextChange, label, action, rows = 9 }: ExpectationJsonFieldProps) {
  const t = useTranslations("eval.preview.expectation");
  const result = parseExpectationJson(text);

  const issue = result.ok
    ? undefined
    : result.reason === "syntax"
      ? t("notJson")
      : t("issueAt", { path: result.path || t("root"), message: result.message });

  return (
    <FormField
      label={label ?? t("label")}
      hint={issue}
      right={
        <span style={s.right}>
          {result.ok ? (
            <Badge color="var(--ok)" bg="var(--ok-bg)" icon="Check">
              {t("valid")}
            </Badge>
          ) : (
            <Badge color="var(--crit)" bg="var(--crit-bg)" icon="X">
              {t("invalid")}
            </Badge>
          )}
          {action}
        </span>
      }
    >
      <Textarea mono rows={rows} value={text} onChange={onTextChange} aria-invalid={!result.ok} spellCheck={false} />
    </FormField>
  );
}
