"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { MemoryEntry, MemoryKind, MemoryScope, MemoryUpdate } from "@devdigest/shared";
import { Button, Checkbox, FormField, SelectInput, Textarea, TextInput } from "@devdigest/ui";
import { ApiError } from "@/lib/api";
import { useUpdateMemory } from "@/lib/hooks/useUpdateMemory";
import { useToast } from "@/lib/toast";
import { ALL_KINDS, ALL_SCOPES, ERROR_CODE } from "./constants";
import { confidencePct, isWideScope, pctToConfidence } from "./helpers";
import { s } from "./styles";

type EditFormProps = { entry: MemoryEntry; onDone: () => void };

/** Edit of content, kind, scope and confidence. A global or team scope shows the workspace-wide confirmation. */
export function EditForm({ entry, onDone }: EditFormProps) {
  const t = useTranslations("memory");
  const toast = useToast();
  const update = useUpdateMemory();
  const [content, setContent] = useState(entry.content);
  const [kind, setKind] = useState<MemoryKind>(entry.kind);
  const [scope, setScope] = useState<MemoryScope>(entry.scope);
  const [pct, setPct] = useState(String(confidencePct(entry.confidence)));
  const [confirmWide, setConfirmWide] = useState(false);

  const confidence = pctToConfidence(pct);
  const wide = isWideScope(scope);
  const canSave = content.trim().length > 0 && confidence !== null && (!wide || confirmWide) && !update.isPending;

  const save = () => {
    if (confidence === null) return;
    const patch: MemoryUpdate = {};
    if (content.trim() !== entry.content) patch.content = content.trim();
    if (kind !== entry.kind) patch.kind = kind;
    if (scope !== entry.scope) patch.scope = scope;
    if (confidence !== entry.confidence) patch.confidence = confidence;
    if (Object.keys(patch).length === 0) return onDone();
    if (wide) patch.confirm_wide_scope = confirmWide;
    update.mutate(
      { id: entry.id, patch },
      {
        onSuccess: () => {
          toast.success(t("detail.saved"));
          onDone();
        },
      },
    );
  };

  const error = update.error;
  const errorText =
    error instanceof ApiError && error.code === ERROR_CODE.wideScopeUnconfirmed
      ? t("detail.wideScopeUnconfirmed")
      : t("detail.saveError");

  return (
    <form
      style={s.form}
      onSubmit={(e) => {
        e.preventDefault();
        if (canSave) save();
      }}
    >
      <FormField label={t("detail.contentLabel")}>
        <Textarea value={content} onChange={setContent} rows={6} />
      </FormField>
      <FormField label={t("detail.kindLabel")}>
        <SelectInput
          mono={false}
          value={kind}
          onChange={(v) => setKind(v as MemoryKind)}
          options={ALL_KINDS.map((value) => ({ value, label: t(`kind.${value}`) }))}
        />
      </FormField>
      <FormField label={t("detail.scopeLabel")}>
        <SelectInput
          mono={false}
          value={scope}
          onChange={(v) => setScope(v as MemoryScope)}
          options={ALL_SCOPES.map((value) => ({ value, label: t(`scope.${value}`) }))}
        />
      </FormField>
      <FormField label={t("detail.confidenceLabel")}>
        <TextInput type="number" min={0} max={100} value={pct} onChange={setPct} />
      </FormField>

      {wide && (
        <div>
          <Checkbox checked={confirmWide} onChange={setConfirmWide} label={t("detail.applyEverywhere")} />
          <p style={s.hint}>{t("detail.applyEverywhereHint")}</p>
        </div>
      )}

      {update.isError && (
        <p role="alert" style={s.formError}>
          {errorText}
        </p>
      )}

      <div style={s.formActions}>
        <Button kind="primary" size="sm" type="submit" disabled={!canSave} loading={update.isPending}>
          {t("detail.save")}
        </Button>
        <Button size="sm" onClick={onDone}>
          {t("detail.cancel")}
        </Button>
      </div>
    </form>
  );
}
