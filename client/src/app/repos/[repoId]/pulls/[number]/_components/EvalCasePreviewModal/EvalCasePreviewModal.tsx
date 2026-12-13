/* EvalCasePreviewModal — review the draft eval case of a triaged finding, then save it.
   The vendor Modal is a fixed overlay, not a portal, so it is portalled out of the card here.
   Everything from the server (names, diffs, PR text) renders as plain text. */
"use client";

import React from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Badge, Button, Checkbox, FormField, Modal, TextInput } from "@devdigest/ui";
import type { EvalCaseCreate, EvalCasePreview, EvalExpectation } from "@devdigest/shared";
import { useGetEvalCasePreview } from "../../../../../../../lib/hooks/useGetEvalCasePreview";
import { useCreateEvalCase } from "../../../../../../../lib/hooks/useCreateEvalCase";
import { useToast } from "../../../../../../../lib/toast";
import { ExpectationJsonField } from "../../../../../../../components/ExpectationJsonField/ExpectationJsonField";
import { formatExpectation, parseExpectationJson } from "../../../../../../../components/ExpectationJsonField/helpers";
import { FrozenInputTabs } from "../../../../../../../components/FrozenInputTabs/FrozenInputTabs";
import { toCaseError, touchesAddedLine, type CaseError } from "./helpers";
import { s } from "./styles";

type EvalCasePreviewModalProps = { findingId: string; onClose: () => void };

export function EvalCasePreviewModal({ findingId, onClose }: EvalCasePreviewModalProps) {
  const t = useTranslations("eval.preview");
  const preview = useGetEvalCasePreview(findingId);

  let body: React.ReactNode;
  let footer: React.ReactNode = (
    <div style={s.footer}>
      <Button kind="ghost" onClick={onClose}>
        {t("cancel")}
      </Button>
    </div>
  );
  if (preview.data) {
    body = <PreviewForm findingId={findingId} preview={preview.data} onClose={onClose} />;
    footer = undefined;
  } else if (preview.error) {
    const err = toCaseError(preview.error);
    body = (
      <div style={s.centered}>
        <div role="alert" style={s.alert}>
          {err.reason ? t(`reason.${err.reason}`) : err.message}
        </div>
      </div>
    );
  } else {
    body = <div style={s.centered}>{t("loading")}</div>;
  }

  return createPortal(
    <Modal width={960} title={t("title")} onClose={onClose} footer={footer}>
      {body}
    </Modal>,
    document.body,
  );
}

function PreviewForm({
  findingId,
  preview,
  onClose,
}: {
  findingId: string;
  preview: EvalCasePreview;
  onClose: () => void;
}) {
  const t = useTranslations("eval.preview");
  const toast = useToast();
  const create = useCreateEvalCase();
  const { draft } = preview;
  const [name, setName] = React.useState(draft.name);
  const [expectation, setExpectation] = React.useState<EvalExpectation | null>(() => {
    const r = parseExpectationJson(formatExpectation(draft.expectation));
    return r.ok ? r.value : null;
  });
  const [confirmed, setConfirmed] = React.useState(false);
  const [error, setError] = React.useState<CaseError | null>(null);

  const mustNotFlag = (expectation?.type ?? draft.expectation.type) === "must_not_flag";
  const touches =
    !!expectation &&
    touchesAddedLine(draft.input.diff, expectation.file, expectation.start_line, expectation.end_line);
  const trimmed = name.trim();
  const blocked =
    !expectation ||
    !touches ||
    trimmed.length === 0 ||
    (mustNotFlag && !confirmed) ||
    preview.existing_case_id !== null ||
    create.isPending;

  const agentHref = `/agents/${preview.agent.id}?tab=evals`;
  const existingCaseId = preview.existing_case_id ?? (error?.reason === "case_exists" ? error.existingCaseId : null);

  function handleSave() {
    if (!expectation || blocked) return;
    setError(null);
    const body: EvalCaseCreate = {
      name: trimmed,
      expectation,
      ...(expectation.type === "must_not_flag" ? { confirm_must_not_flag: true } : {}),
    };
    create.mutate(
      { findingId, body },
      {
        onSuccess: () => {
          toast.success(t("saved"));
          onClose();
        },
        onError: (e) => setError(toCaseError(e)),
      },
    );
  }

  const errorText = error
    ? error.reason === "invalid_expectation" && error.field
      ? `${error.field}: ${error.message}`
      : error.reason
        ? t(`reason.${error.reason}`)
        : error.message
    : null;

  return (
    <>
      <div style={s.grid}>
        <div style={s.left}>
          <FormField label={t("nameLabel")} required>
            <TextInput value={name} onChange={setName} maxLength={80} />
          </FormField>
          <FrozenInputTabs input={draft.input} />
        </div>
        <div style={s.right}>
          <div style={s.draftRow}>
            <span>{t("agentLine", { agent: preview.agent.name })}</span>
            {mustNotFlag && (
              <Badge color="var(--warn)" bg="var(--bg-surface)">
                {t("draft")}
              </Badge>
            )}
          </div>
          <ExpectationJsonField initial={draft.expectation} onChange={setExpectation} />
          {expectation && !touches && <div style={s.hint}>{t("reason.invalid_expectation")}</div>}
          {mustNotFlag && <Checkbox checked={confirmed} onChange={setConfirmed} label={t("confirm")} />}
          {preview.warnings.length > 0 && (
            <div>
              <strong>{t("warnings")}</strong>
              <ul style={s.warnings}>
                {preview.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </div>
          )}
          {existingCaseId && (
            <div style={s.notice}>
              <span>{t("existingCase")}</span>
              <Link href={agentHref} style={s.link}>
                {t("openExisting")}
              </Link>
            </div>
          )}
          {errorText && (
            <div role="alert" style={s.alert}>
              {errorText}
            </div>
          )}
        </div>
      </div>
      <div style={{ ...s.footer, padding: "16px 24px", borderTop: "1px solid var(--border)", background: "var(--bg-surface)" }}>
        <Button kind="ghost" onClick={onClose}>
          {t("cancel")}
        </Button>
        <Button kind="primary" icon="Check" disabled={blocked} onClick={handleSave}>
          {create.isPending ? t("saving") : t("save")}
        </Button>
      </div>
    </>
  );
}
