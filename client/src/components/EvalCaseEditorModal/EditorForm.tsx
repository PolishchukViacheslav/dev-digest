/* EditorForm — the case editor itself (mockup 6): name and input on the left, the expected output with
   its controls and the latest run on the right, Run on save / Cancel / Run case / Save in the footer.
   A new case and a manual one edit their input; a case built from a finding shows it frozen. */
"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Button, FormField, Modal, TextInput, Toggle } from "@devdigest/ui";
import type { EvalCase, EvalCaseInputDraft } from "@devdigest/shared";
import { EvalCaseRunBanner } from "@/components/EvalCaseRunBanner/EvalCaseRunBanner";
import { ExpectationJsonField } from "@/components/ExpectationJsonField/ExpectationJsonField";
import { formatExpectation, parseExpectationJson } from "@/components/ExpectationJsonField/helpers";
import { FrozenInputTabs } from "@/components/FrozenInputTabs/FrozenInputTabs";
import { diffFiles, touchesAddedLine } from "@/lib/evalDiff";
import { evalErrorText } from "@/lib/evalErrors";
import { useCreateManualEvalCase } from "@/lib/hooks/useCreateManualEvalCase";
import { useEvalCaseRunStates } from "@/lib/hooks/useEvalCaseRunStates";
import { useRunDraftEvalCase } from "@/lib/hooks/useRunDraftEvalCase";
import { useRunSavedEvalCase } from "@/lib/hooks/useRunSavedEvalCase";
import { useUpdateEvalCase } from "@/lib/hooks/useUpdateEvalCase";
import type { EvalOwner } from "@/lib/queries/evalQueries";
import { useToast } from "@/lib/toast";
import { ExpectationControls } from "./ExpectationControls";
import { InputEditor } from "./InputEditor";
import { NEW_CASE_EXPECTATION, pickBannerView, sameExpectation, skeletonText } from "./helpers";
import { EDITOR_WIDTH, s } from "./styles";

/** Max length of a case name (EvalManualCaseCreate). */
const NAME_MAX = 80;

type EditorFormProps = {
  owner: EvalOwner;
  ownerName: string;
  /** The saved case being edited; null for a new one. */
  initial: EvalCase | null;
  runAgentId?: string;
  onClose: () => void;
};

export function EditorForm({ owner, ownerName, initial, runAgentId, onClose }: EditorFormProps) {
  const t = useTranslations("eval");
  const toast = useToast();
  const create = useCreateManualEvalCase();
  const update = useUpdateEvalCase();
  const runSaved = useRunSavedEvalCase();
  const runDraft = useRunDraftEvalCase();
  const runStates = useEvalCaseRunStates();
  const runOnSaveId = useId();

  const [name, setName] = useState(initial?.name ?? "");
  const [diff, setDiff] = useState(initial?.input.diff ?? "");
  const [prTitle, setPrTitle] = useState(initial?.input.pr.title ?? "");
  const [prDescription, setPrDescription] = useState(initial?.input.pr.description ?? "");
  const [text, setText] = useState(() => formatExpectation(initial?.expectation ?? NEW_CASE_EXPECTATION));
  const [runOnSave, setRunOnSave] = useState(false);
  const [lastRun, setLastRun] = useState<"saved" | "draft" | null>(null);

  // A draft's Run case result belongs to the draft that ran: any edit hides it. The mutation itself is not
  // reset, so a run still in flight keeps Run case disabled until it settles (no second paid call).
  // The saved case's stored last run (and a run of the saved case) stays, because it still describes the stored case.
  function edited<T>(set: (value: T) => void) {
    return (value: T) => {
      set(value);
      setLastRun((current) => (current === "draft" ? null : current));
    };
  }
  const editName = edited(setName);
  const editText = edited(setText);

  // A case built from a finding keeps the input it was frozen with.
  const frozen = initial && initial.source !== null ? initial.input : null;
  const input: EvalCaseInputDraft = frozen
    ? { diff: frozen.diff, pr: frozen.pr }
    : { diff, pr: { title: prTitle, description: prDescription } };
  const files = frozen ? frozen.files : diffFiles(diff);

  const parsed = parseExpectationJson(text);
  const expectation = parsed.ok ? parsed.value : null;
  const trimmed = name.trim();
  const touches =
    expectation !== null &&
    touchesAddedLine(input.diff, expectation.file, expectation.start_line, expectation.end_line);
  const inputChanged =
    !frozen &&
    initial !== null &&
    (diff !== initial.input.diff ||
      prTitle !== initial.input.pr.title ||
      prDescription !== initial.input.pr.description);
  const dirty =
    initial === null ||
    trimmed !== initial.name ||
    expectation === null ||
    !sameExpectation(expectation, initial.expectation) ||
    inputChanged;
  const ready = trimmed.length > 0 && expectation !== null && touches && files.length > 0;

  const savedRun = initial ? runStates.get(initial.id) : undefined;
  const running = runDraft.isPending || savedRun?.status === "pending";
  const saving = create.isPending || update.isPending;
  const saveError = initial ? update.error : create.error;
  const saveErrorText = saveError ? evalErrorText(saveError) : null;
  const view = pickBannerView({
    lastRun,
    draft: { status: runDraft.status, error: runDraft.error, data: runDraft.data },
    saved: savedRun,
    lastResult: initial?.last_result ?? null,
    expectation: initial?.expectation ?? null,
  });

  function runCase() {
    if (!expectation || !ready) return;
    // An unchanged saved case runs as itself (and is stored); anything else runs as a draft (nothing stored).
    if (initial && !dirty) {
      setLastRun("saved");
      runSaved.mutate({ owner, caseId: initial.id, agentId: runAgentId });
      return;
    }
    setLastRun("draft");
    runDraft.mutate({
      owner,
      draft: {
        name: trimmed,
        expectation,
        input,
        ...(owner.kind === "skill" && runAgentId ? { agent_id: runAgentId } : {}),
      },
    });
  }

  function save() {
    if (!expectation || !ready) return;
    const onSuccess = (saved: EvalCase) => {
      // The run outlives this modal; the case row shows it as running until the result lands.
      if (runOnSave) runSaved.mutate({ owner, caseId: saved.id, agentId: runAgentId });
      toast.success(t("editor.saved"));
      onClose();
    };
    if (!initial) {
      create.mutate({ owner, body: { name: trimmed, expectation, input } }, { onSuccess });
    } else {
      update.mutate(
        {
          owner,
          caseId: initial.id,
          patch: { name: trimmed, expectation, ...(inputChanged ? { input } : {}) },
        },
        { onSuccess },
      );
    }
  }

  const footer = (
    <div style={s.footer}>
      <div style={s.toggleRow}>
        <Toggle id={runOnSaveId} on={runOnSave} onChange={setRunOnSave} />
        <label htmlFor={runOnSaveId} style={s.toggleLabel}>
          {t("editor.runOnSave")}
        </label>
      </div>
      <div style={s.actions}>
        <Button kind="ghost" onClick={onClose}>
          {t("editor.cancel")}
        </Button>
        <Button icon="Play" disabled={!ready || running} onClick={runCase}>
          {running ? t("editor.running") : t("editor.runCase")}
        </Button>
        <Button kind="primary" icon="Check" disabled={!ready || saving} onClick={save}>
          {saving ? t("editor.saving") : t("editor.save")}
        </Button>
      </div>
    </div>
  );

  return (
    <Modal
      width={EDITOR_WIDTH}
      title={initial ? t("editor.titleEdit", { name: initial.name }) : t("editor.titleNew")}
      subtitle={t("editor.subtitle", { owner: ownerName })}
      onClose={onClose}
      footer={footer}
    >
      <div style={s.grid}>
        <div style={s.left}>
          <FormField label={t("editor.nameLabel")} required>
            <TextInput value={name} onChange={editName} maxLength={NAME_MAX} mono />
          </FormField>
          <p style={s.sectionLabel}>{t("editor.inputLabel")}</p>
          {frozen ? (
            <>
              <p style={s.muted}>{t("editor.frozenNote")}</p>
              <FrozenInputTabs input={frozen} />
            </>
          ) : (
            <InputEditor
              diff={diff}
              prTitle={prTitle}
              prDescription={prDescription}
              files={files}
              onDiffChange={edited(setDiff)}
              onPrTitleChange={edited(setPrTitle)}
              onPrDescriptionChange={edited(setPrDescription)}
            />
          )}
        </div>
        <div style={s.right}>
          <ExpectationJsonField
            label={t("editor.expectedOutput")}
            text={text}
            onTextChange={editText}
            rows={12}
            action={
              <Button size="sm" icon="Plus" onClick={() => editText(skeletonText(input.diff))}>
                {t("editor.skeleton")}
              </Button>
            }
          />
          <ExpectationControls text={text} files={files} onTextChange={editText} />
          {expectation && !touches && <p style={s.hint}>{t("editor.rangeHint", { file: expectation.file })}</p>}
          {saveErrorText && (
            <div role="alert" style={s.alert}>
              {t(`errors.${saveErrorText.key}`, { field: saveErrorText.field, message: saveErrorText.message })}
            </div>
          )}
          {view && <EvalCaseRunBanner view={view} />}
        </div>
      </div>
    </Modal>
  );
}
