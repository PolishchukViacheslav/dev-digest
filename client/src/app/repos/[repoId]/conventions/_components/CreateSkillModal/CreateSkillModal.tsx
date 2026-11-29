"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { ConventionSkillDraft } from "@devdigest/shared";
import { SkillSlug } from "@devdigest/shared";
import { Button, FormField, Modal, Skeleton, Textarea, TextInput, Toggle } from "@devdigest/ui";
import { useGetConventionSkillDraft } from "@/lib/hooks/useGetConventionSkillDraft";
import { useCreateConventionSkill } from "@/lib/hooks/useCreateConventionSkill";
import { useToast } from "@/lib/toast";

interface Props {
  repoId: string;
  repoName: string;
  onClose: () => void;
}

/** Review and edit the skill merged from the accepted conventions, then save or cancel. */
export function CreateSkillModal({ repoId, repoName, onClose }: Props) {
  const t = useTranslations("conventions.modal");
  const { data: draft, isLoading, isError, error } = useGetConventionSkillDraft(repoId, true);

  return (
    <Modal
      width={760}
      title={t("title")}
      subtitle={draft ? t("subtitle", { count: draft.convention_ids.length, repo: repoName }) : undefined}
      onClose={onClose}
    >
      {isLoading && <Skeleton height={320} />}
      {isError && (
        <p role="alert">
          {t("draftError")} {error.message}
        </p>
      )}
      {draft && <DraftForm repoId={repoId} draft={draft} onClose={onClose} />}
    </Modal>
  );
}

/** Mounted once the draft has loaded, so the fields start from it without an effect. */
function DraftForm({
  repoId,
  draft,
  onClose,
}: {
  repoId: string;
  draft: ConventionSkillDraft;
  onClose: () => void;
}) {
  const t = useTranslations("conventions.modal");
  const toast = useToast();
  const create = useCreateConventionSkill(repoId);
  const [name, setName] = useState(draft.name);
  const [description, setDescription] = useState(draft.description);
  const [body, setBody] = useState(draft.body);
  const [enabled, setEnabled] = useState(false);

  const nameOk = SkillSlug.safeParse(name).success;
  const canSave = nameOk && description.trim() !== "" && body.trim() !== "" && !create.isPending;

  const save = () =>
    create.mutate(
      { name: name.trim(), description: description.trim(), body, enabled },
      {
        onSuccess: (skill) => {
          toast.success(t("created", { name: skill.name }));
          onClose();
        },
        onError: (e) => toast.error(`${t("createFailed")}: ${e.message}`),
      },
    );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <FormField label={t("name")} required hint={t("nameHint")}>
        <TextInput value={name} onChange={setName} mono />
      </FormField>
      <FormField label={t("description")} required>
        <TextInput value={description} onChange={setDescription} />
      </FormField>
      <FormField label={t("enabled")} hint={t("enabledHint")}>
        <Toggle on={enabled} onChange={setEnabled} />
      </FormField>
      <FormField label={t("body")} required>
        <Textarea value={body} onChange={setBody} rows={16} mono />
      </FormField>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <Button onClick={onClose}>{t("cancel")}</Button>
        <Button kind="primary" icon="Sparkles" loading={create.isPending} disabled={!canSave} onClick={save}>
          {create.isPending ? t("creating") : t("create")}
        </Button>
      </div>
    </div>
  );
}
