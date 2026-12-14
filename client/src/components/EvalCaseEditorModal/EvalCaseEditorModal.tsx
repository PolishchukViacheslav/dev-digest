/* EvalCaseEditorModal — "New eval case" and "Edit" of an agent's or a skill's case. Loads a saved case
   (its frozen input is not in the list), then hands it to the form. The vendor Modal is a fixed overlay,
   not a portal, so it is portalled to <body> here, as EvalCasePreviewModal does. */
"use client";

import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { Button, Modal, Skeleton } from "@devdigest/ui";
import { useGetEvalCase } from "@/lib/hooks/useGetEvalCase";
import type { EvalOwner } from "@/lib/queries/evalQueries";
import { EditorForm } from "./EditorForm";
import { EDITOR_WIDTH, s } from "./styles";

type EvalCaseEditorModalProps = {
  owner: EvalOwner;
  /** Agent or skill name, shown in the subtitle. */
  ownerName: string;
  /** The case to edit; null opens a new one. */
  caseId: string | null;
  /** Executing agent of a skill owner's runs. */
  runAgentId?: string;
  onClose: () => void;
};

export function EvalCaseEditorModal({ caseId, owner, ownerName, runAgentId, onClose }: EvalCaseEditorModalProps) {
  return createPortal(
    caseId ? (
      <SavedCaseEditor caseId={caseId} owner={owner} ownerName={ownerName} runAgentId={runAgentId} onClose={onClose} />
    ) : (
      <EditorForm initial={null} owner={owner} ownerName={ownerName} runAgentId={runAgentId} onClose={onClose} />
    ),
    document.body,
  );
}

function SavedCaseEditor({ caseId, owner, ownerName, runAgentId, onClose }: EvalCaseEditorModalProps & { caseId: string }) {
  const t = useTranslations("eval");
  const query = useGetEvalCase(owner, caseId);

  if (query.data) {
    return (
      <EditorForm
        key={query.data.id}
        initial={query.data}
        owner={owner}
        ownerName={ownerName}
        runAgentId={runAgentId}
        onClose={onClose}
      />
    );
  }

  return (
    <Modal
      width={EDITOR_WIDTH}
      title={t("editor.titleLoading")}
      subtitle={t("editor.subtitle", { owner: ownerName })}
      onClose={onClose}
    >
      <div style={s.centered}>
        {query.isError ? (
          <div role="alert" style={s.alert}>
            <span>{t("editor.loadError")}</span>
            <Button size="sm" onClick={() => query.refetch()}>
              {t("common.retry")}
            </Button>
          </div>
        ) : (
          <div role="status" aria-label={t("editor.loading")}>
            <Skeleton height={240} />
          </div>
        )}
      </div>
    </Modal>
  );
}
