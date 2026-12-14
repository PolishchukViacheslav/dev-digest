/* EvalCasePreviewModal — review the draft eval case of a triaged finding, try it with Run case (nothing is
   stored), then save it. The vendor Modal is a fixed overlay, not a portal, so it is portalled out of the
   card here. Everything from the server (names, diffs, PR text) renders as plain text. */
"use client";

import React from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Badge, Button, Checkbox, FormField, Modal, TextInput } from "@devdigest/ui";
import type { EvalCaseCreate, EvalCasePreview } from "@devdigest/shared";
import { EvalCaseRunBanner } from "@/components/EvalCaseRunBanner/EvalCaseRunBanner";
import { outcomeFromRun } from "@/components/EvalCaseRunBanner/helpers";
import { ExpectationJsonField } from "@/components/ExpectationJsonField/ExpectationJsonField";
import { formatExpectation, parseExpectationJson } from "@/components/ExpectationJsonField/helpers";
import { FrozenInputTabs } from "@/components/FrozenInputTabs/FrozenInputTabs";
import { touchesAddedLine } from "@/lib/evalDiff";
import { useCreateEvalCase } from "@/lib/hooks/useCreateEvalCase";
import { useGetEvalCasePreview } from "@/lib/hooks/useGetEvalCasePreview";
import { useRunFindingEvalDraft } from "@/lib/hooks/useRunFindingEvalDraft";
import { useToast } from "@/lib/toast";
import { toCaseError, type CaseError } from "./helpers";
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
  const runDraft = useRunFindingEvalDraft();
  const { draft } = preview;
  const [name, setName] = React.useState(draft.name);
  const [text, setText] = React.useState(() => formatExpectation(draft.expectation));
  const [confirmed, setConfirmed] = React.useState(false);
  const [error, setError] = React.useState<CaseError | null>(null);
  const [draftVersion, setDraftVersion] = React.useState(0);
  const [ranVersion, setRanVersion] = React.useState<number | null>(null);

  const parsed = parseExpectationJson(text);
  const expectation = parsed.ok ? parsed.value : null;
  const mustNotFlag = (expectation?.type ?? draft.expectation.type) === "must_not_flag";
  const touches =
    !!expectation &&
    touchesAddedLine(draft.input.diff, expectation.file, expectation.start_line, expectation.end_line);
  const trimmed = name.trim();
  // Running stores nothing, so an unconfirmed must_not_flag may run; it only needs a usable draft.
  const runnable = !!expectation && touches && trimmed.length > 0;
  const blocked =
    !runnable || (mustNotFlag && !confirmed) || preview.existing_case_id !== null || create.isPending;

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

  // A Run case result belongs to the draft that ran; once the name or expectation changes it no longer applies.
  // Each edit bumps the draft version and the result shows only for the version that ran. The mutation is not
  // reset, so a run still in flight keeps Run case disabled until it settles (no second paid call).
  function editName(next: string) {
    setName(next);
    setDraftVersion((v) => v + 1);
  }
  function editText(next: string) {
    setText(next);
    setDraftVersion((v) => v + 1);
  }

  function handleRun() {
    if (!expectation || !runnable) return;
    setRanVersion(draftVersion);
    runDraft.mutate({ findingId, body: { name: trimmed, expectation } });
  }
  const runIsCurrent = ranVersion === draftVersion;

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
            <TextInput value={name} onChange={editName} maxLength={80} />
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
          <ExpectationJsonField text={text} onTextChange={editText} />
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
          {runDraft.isPending ? (
            <EvalCaseRunBanner view={{ state: "running" }} />
          ) : !runIsCurrent ? null : runDraft.isError ? (
            <EvalCaseRunBanner view={{ state: "error", error: runDraft.error }} />
          ) : runDraft.data ? (
            <EvalCaseRunBanner view={{ state: "result", outcome: outcomeFromRun(runDraft.data) }} />
          ) : null}
        </div>
      </div>
      <div style={s.formFooter}>
        <Button kind="ghost" onClick={onClose}>
          {t("cancel")}
        </Button>
        <Button icon="Play" disabled={!runnable || runDraft.isPending} onClick={handleRun}>
          {runDraft.isPending ? t("running") : t("runCase")}
        </Button>
        <Button kind="primary" icon="Check" disabled={blocked} onClick={handleSave}>
          {create.isPending ? t("saving") : t("save")}
        </Button>
      </div>
    </>
  );
}
