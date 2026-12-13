"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button, FormField, Modal, Textarea, TextInput } from "@devdigest/ui";
import type { EvalCaseSummary, EvalExpectation } from "@devdigest/shared";
import { ExpectationJsonField } from "@/components/ExpectationJsonField/ExpectationJsonField";
import { formatExpectation, parseExpectationJson } from "@/components/ExpectationJsonField/helpers";
import { useUpdateEvalCase } from "@/lib/hooks/useUpdateEvalCase";
import { s } from "./styles";

type EditCaseModalProps = { agentId: string; evalCase: EvalCaseSummary; onClose: () => void };

export function EditCaseModal({ agentId, evalCase, onClose }: EditCaseModalProps) {
  const t = useTranslations("eval.evalsTab");
  const update = useUpdateEvalCase();
  const [name, setName] = useState(evalCase.name);
  const [notes, setNotes] = useState(evalCase.notes ?? "");
  const [expectation, setExpectation] = useState<EvalExpectation | null>(() => {
    const r = parseExpectationJson(formatExpectation(evalCase.expectation));
    return r.ok ? r.value : null;
  });
  const valid = name.trim().length > 0 && expectation !== null;

  function save() {
    if (!expectation) return;
    update.mutate(
      { agentId, caseId: evalCase.id, patch: { name: name.trim(), notes: notes.trim() || null, expectation } },
      { onSuccess: onClose },
    );
  }

  return (
    <Modal
      width={640}
      title={t("editTitle")}
      onClose={onClose}
      footer={
        <div style={s.footer}>
          <Button onClick={onClose}>{t("cancel")}</Button>
          <Button kind="primary" disabled={!valid || update.isPending} onClick={save}>
            {update.isPending ? t("saving") : t("save")}
          </Button>
        </div>
      }
    >
      <div style={s.form}>
        <FormField label={t("nameLabel")}>
          <TextInput value={name} onChange={setName} />
        </FormField>
        <FormField label={t("notesLabel")}>
          <Textarea value={notes} onChange={setNotes} rows={3} />
        </FormField>
        <ExpectationJsonField initial={evalCase.expectation} onChange={setExpectation} />
        {update.isError && (
          <p role="alert" style={s.error}>
            {update.error.message}
          </p>
        )}
      </div>
    </Modal>
  );
}
