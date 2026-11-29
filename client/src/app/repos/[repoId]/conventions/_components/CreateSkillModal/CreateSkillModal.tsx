"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { ConventionCandidate, ConventionSkillDraft } from "@devdigest/shared";
import { SkillSlug } from "@devdigest/shared";
import { Button, Checkbox, FormField, Modal, Skeleton, Textarea, TextInput, Toggle } from "@devdigest/ui";
import { useGetConventions } from "@/lib/hooks/useGetConventions";
import { useGetConventionSkillDraft } from "@/lib/hooks/useGetConventionSkillDraft";
import { useCreateConventionSkill } from "@/lib/hooks/useCreateConventionSkill";
import { useToast } from "@/lib/toast";
import { s } from "./styles";

interface Props {
  repoId: string;
  repoName: string;
  onClose: () => void;
}

/**
 * Review and edit the skill merged from the accepted conventions, then save or cancel.
 * Unticking conventions builds a skill from a subset, so the accepted set can be split
 * into several skills.
 */
export function CreateSkillModal({ repoId, repoName, onClose }: Props) {
  const t = useTranslations("conventions.modal");
  const { data: list } = useGetConventions(repoId);
  const accepted = (list?.candidates ?? []).filter((c) => c.status === "accepted");
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const selected = accepted.filter((c) => !excluded.has(c.id));
  // The whole set needs no ids (undefined); a subset sends exactly the ticked ones.
  const ids = excluded.size === 0 ? undefined : selected.map((c) => c.id);
  const { data: draft, isLoading, isError, error } = useGetConventionSkillDraft(repoId, ids);

  const toggle = (id: string, on: boolean) =>
    setExcluded((prev) => {
      const next = new Set(prev);
      if (on) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <Modal
      width={760}
      title={t("title")}
      subtitle={t("subtitle", { count: selected.length, repo: repoName })}
      onClose={onClose}
    >
      <div style={s.body}>
        {accepted.length > 1 && (
          <FormField label={t("select")} hint={t("selectHint")}>
            <div style={s.selection}>
              {accepted.map((c: ConventionCandidate) => (
                <Checkbox
                  key={c.id}
                  checked={!excluded.has(c.id)}
                  onChange={(on) => toggle(c.id, on)}
                  label={c.rule}
                />
              ))}
            </div>
          </FormField>
        )}
        {isLoading && <Skeleton height={320} />}
        {isError && (
          <p role="alert">
            {t("draftError")} {error.message}
          </p>
        )}
        {/* Keyed by the selection: a new subset starts from its own draft. */}
        {draft && selected.length > 0 && (
          <DraftForm
            key={ids?.join(",") ?? "all"}
            repoId={repoId}
            ids={ids}
            draft={draft}
            onClose={onClose}
          />
        )}
      </div>
    </Modal>
  );
}

/** Mounted once the draft has loaded, so the fields start from it without an effect. */
function DraftForm({
  repoId,
  ids,
  draft,
  onClose,
}: {
  repoId: string;
  ids: string[] | undefined;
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
      {
        ...(ids ? { convention_ids: ids } : {}),
        name: name.trim(),
        description: description.trim(),
        body,
        enabled,
      },
      {
        onSuccess: (skill) => {
          toast.success(t("created", { name: skill.name }));
          onClose();
        },
        onError: (e) => toast.error(`${t("createFailed")}: ${e.message}`),
      },
    );

  return (
    <div style={s.body}>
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
      <div style={s.footer}>
        <Button onClick={onClose}>{t("cancel")}</Button>
        <Button kind="primary" icon="Sparkles" loading={create.isPending} disabled={!canSave} onClick={save}>
          {create.isPending ? t("creating") : t("create")}
        </Button>
      </div>
    </div>
  );
}
