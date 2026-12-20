/* LearnDialog — turn a decided finding into a memory entry. Prefilled from the decision (DEC5): the text,
   kind `learning` (dismissed) or `convention` (accepted), scope `repo`, confidence 90 %. Scope `global`
   or `team` needs the "Apply to every repository" tick. The vendor Modal is a fixed overlay, not a
   portal, and the card is dimmed once decided, so the dialog is portalled to <body>. Finding text is
   model output: it only ever lands in a plain text field. */
"use client";

import React from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button, Checkbox, FormField, Modal, SelectInput, Textarea, TextInput } from "@devdigest/ui";
import { MemoryKind, MemoryScope } from "@devdigest/shared";
import type { FindingRecord, LearnResponse } from "@devdigest/shared";
import { usePullDetail } from "@/lib/hooks/core";
import { useLearnFinding } from "@/lib/hooks/useLearnFinding";
import { ApiError } from "@/lib/api";
import { LEARN_CONTENT_MAX, LEARN_DEFAULT_CONFIDENCE_PCT } from "./constants";
import { confidenceFromPercent, defaultLearnKind, findingDecision } from "./helpers";
import { learnStyles as s } from "./styles";

export interface LearnDialogProps {
  f: FindingRecord;
  prId?: string | null;
  /** The PR's number when the caller knows it; looked up from `prId` otherwise. */
  prNumber?: number | null;
  onClose: () => void;
}

export function LearnDialog({ f, prId, prNumber, onClose }: LearnDialogProps) {
  const t = useTranslations("prReview");
  // Only fetched when the caller did not pass the number (the PR page's panel does not).
  const { data: pr } = usePullDetail(prNumber == null ? prId : null);
  const number = prNumber ?? pr?.number ?? null;
  const decision = findingDecision(f);

  return createPortal(
    <Modal
      width={620}
      title={t("finding.learn.title")}
      subtitle={t("finding.learn.subtitle")}
      onClose={onClose}
    >
      {number == null || !decision ? (
        <div style={s.centered}>{t("finding.learn.loadingPr")}</div>
      ) : (
        <LearnForm f={f} number={number} decision={decision} onClose={onClose} />
      )}
    </Modal>,
    document.body,
  );
}

function LearnForm({
  f,
  number,
  decision,
  onClose,
}: {
  f: FindingRecord;
  number: number;
  decision: "accepted" | "dismissed";
  onClose: () => void;
}) {
  const t = useTranslations("prReview");
  const learn = useLearnFinding();
  const [content, setContent] = React.useState(() =>
    t(decision === "dismissed" ? "finding.learn.contentDismissed" : "finding.learn.contentAccepted", {
      title: f.title,
      file: f.file,
      number,
    }),
  );
  const [kind, setKind] = React.useState<MemoryKind>(defaultLearnKind(decision));
  const [scope, setScope] = React.useState<MemoryScope>("repo");
  const [pct, setPct] = React.useState(String(LEARN_DEFAULT_CONFIDENCE_PCT));
  const [confirmWide, setConfirmWide] = React.useState(false);
  const [result, setResult] = React.useState<LearnResponse | null>(null);

  const wide = scope !== "repo";
  const confidence = confidenceFromPercent(pct);
  const text = content.trim();
  const canSubmit = text.length > 0 && confidence != null && (!wide || confirmWide) && !learn.isPending;

  const submit = () => {
    if (!canSubmit || confidence == null) return;
    learn.mutate(
      {
        findingId: f.id,
        body: { content: text, kind, scope, confidence, confirm_wide_scope: wide && confirmWide },
      },
      { onSuccess: setResult },
    );
  };

  if (result) {
    return (
      <div style={s.body}>
        <p role="status" style={s.result}>
          {result.created ? t("finding.learn.created") : t("finding.learn.existing")}{" "}
          <Link href="/memory" style={s.resultLink}>
            {t("finding.learn.openMemory")}
          </Link>
        </p>
        <div style={s.footer}>
          <Button kind="primary" size="sm" onClick={onClose}>
            {t("finding.learn.done")}
          </Button>
        </div>
        <div style={{ height: 20 }} />
      </div>
    );
  }

  return (
    <form
      style={s.body}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <FormField label={t("finding.learn.contentLabel")}>
        <Textarea value={content} onChange={setContent} rows={3} maxLength={LEARN_CONTENT_MAX} />
      </FormField>
      <div style={s.row}>
        <FormField label={t("finding.learn.kindLabel")}>
          <SelectInput
            mono={false}
            value={kind}
            onChange={(v) => setKind(MemoryKind.parse(v))}
            options={MemoryKind.options.map((k) => ({ value: k, label: t(`finding.learn.kind.${k}`) }))}
          />
        </FormField>
        <FormField label={t("finding.learn.scopeLabel")}>
          <SelectInput
            mono={false}
            value={scope}
            onChange={(v) => {
              setScope(MemoryScope.parse(v));
              setConfirmWide(false);
            }}
            options={MemoryScope.options.map((k) => ({ value: k, label: t(`finding.learn.scope.${k}`) }))}
          />
        </FormField>
        <FormField label={t("finding.learn.confidenceLabel")}>
          <TextInput type="number" min={0} max={100} value={pct} onChange={setPct} />
        </FormField>
      </div>
      {wide && (
        <div style={s.wide}>
          <Checkbox checked={confirmWide} onChange={setConfirmWide} label={t("finding.learn.confirmWide")} />
          <div style={s.hint}>{t("finding.learn.confirmWideHint")}</div>
        </div>
      )}
      {learn.isError && (
        <div role="alert" style={s.error}>
          {learn.error instanceof ApiError ? learn.error.message : t("finding.learn.error")}
        </div>
      )}
      <div style={s.footer}>
        <Button kind="ghost" size="sm" onClick={onClose}>
          {t("finding.learn.cancel")}
        </Button>
        <Button kind="primary" size="sm" type="submit" loading={learn.isPending} disabled={!canSubmit}>
          {learn.isPending ? t("finding.learn.saving") : t("finding.learn.submit")}
        </Button>
      </div>
      <div style={{ height: 20 }} />
    </form>
  );
}
