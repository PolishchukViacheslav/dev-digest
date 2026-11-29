/* ConfigTab — edit a skill's name (a slug), description, type and markdown body.
   Save sends the form; a changed body becomes a new version (with an optional message).
   The Enabled switch saves at once, like the one on the skill card, so the two never
   disagree and Save can't overwrite a toggle made elsewhere. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, FormField, SelectInput, TextInput, Textarea, Toggle } from "@devdigest/ui";
import type { Skill, SkillType } from "@devdigest/shared";
import { useUpdateSkill } from "@/lib/hooks/useUpdateSkill";
import { useToast } from "@/lib/toast";
import { estimateTokens } from "@/lib/tokenEstimate";
import { SKILL_TYPES } from "../../../../../constants";
import { isValidSkillName } from "../../../../../helpers";
import { s } from "./styles";

const BODY_ROWS = 16;

export function ConfigTab({ skill }: { skill: Skill }) {
  const t = useTranslations("skills");
  const toast = useToast();
  const save = useUpdateSkill();
  const toggle = useUpdateSkill();
  // The form starts from `skill` and is not re-synced: the parent remounts it with
  // `key={skill.id}` when another skill is opened.
  const [name, setName] = React.useState(skill.name);
  const [description, setDescription] = React.useState(skill.description);
  const [type, setType] = React.useState<SkillType>(skill.type);
  const [body, setBody] = React.useState(skill.body);
  const [versionMessage, setVersionMessage] = React.useState("");
  const enabledId = React.useId();
  const enabledHintId = React.useId();

  const nameValid = isValidSkillName(name);
  const bodyDirty = body !== skill.body;
  const bodyEmpty = body.trim() === "";
  const dirty = name !== skill.name || description !== skill.description || type !== skill.type || bodyDirty;
  const canSave = dirty && nameValid && !bodyEmpty && !save.isPending;
  const typeOptions = SKILL_TYPES.map((v) => ({ value: v, label: t(`listItem.type.${v}`) }));

  const submit = () =>
    save.mutate(
      {
        skillId: skill.id,
        patch: {
          name: name.trim(),
          description,
          type,
          // Only a changed body is sent, so a metadata edit never creates a version.
          ...(bodyDirty ? { body } : {}),
          ...(bodyDirty && versionMessage.trim() ? { version_message: versionMessage.trim() } : {}),
        },
      },
      {
        // Failures are surfaced by the global mutation error toast.
        onSuccess: (saved) => {
          // Start over from what the server stored (e.g. the trimmed name).
          setName(saved.name);
          setDescription(saved.description);
          setType(saved.type);
          setBody(saved.body);
          setVersionMessage("");
          toast.success(t("detail.editor.config.savedToast", { version: saved.version }));
        },
      },
    );

  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <h2 style={s.h2}>{t("detail.editor.config.title")}</h2>
        <div style={s.enabledLabel}>
          <label htmlFor={enabledId}>{t("detail.editor.config.enabled")}</label>
          <Toggle
            id={enabledId}
            on={skill.enabled}
            onChange={(enabled) => toggle.mutate({ skillId: skill.id, patch: { enabled } })}
            size={16}
            aria-describedby={enabledHintId}
          />
        </div>
      </div>
      <p id={enabledHintId} style={s.enabledHint}>
        {t("detail.editor.config.enabledHint")}
      </p>

      <FormField
        label={t("detail.editor.config.name")}
        required
        hint={
          nameValid ? (
            t("detail.editor.config.nameHint")
          ) : (
            <span style={s.error}>{t("detail.editor.config.nameInvalid")}</span>
          )
        }
      >
        <TextInput
          value={name}
          onChange={setName}
          placeholder={t("detail.editor.config.namePlaceholder")}
          mono
          aria-invalid={!nameValid || undefined}
        />
      </FormField>
      <FormField
        label={t("detail.editor.config.description")}
        hint={t("detail.editor.config.descriptionHint")}
      >
        <TextInput value={description} onChange={setDescription} />
      </FormField>
      <FormField label={t("detail.editor.config.type")}>
        <SelectInput value={type} onChange={(v) => setType(v as SkillType)} options={typeOptions} />
      </FormField>
      <FormField
        label={t("detail.editor.config.body")}
        required
        hint={
          bodyEmpty ? (
            <span style={s.error}>{t("detail.editor.config.bodyRequired")}</span>
          ) : (
            t("detail.editor.config.bodyHint")
          )
        }
        right={
          <span style={s.bodyMeta}>
            {bodyDirty && <span style={s.unsaved}>{t("detail.editor.config.unsaved")}</span>}
            <span style={s.tokens}>{t("detail.editor.config.tokens", { count: estimateTokens(body) })}</span>
          </span>
        }
      >
        <Textarea
          value={body}
          onChange={setBody}
          rows={BODY_ROWS}
          mono
          aria-invalid={bodyEmpty || undefined}
        />
      </FormField>
      {bodyDirty && (
        <FormField label={t("detail.editor.config.versionMessage")}>
          <TextInput
            value={versionMessage}
            onChange={setVersionMessage}
            placeholder={t("detail.editor.config.versionMessagePlaceholder")}
          />
        </FormField>
      )}
      <div style={s.actions}>
        <Button kind="primary" icon="Check" onClick={submit} disabled={!canSave}>
          {save.isPending ? t("detail.editor.config.saving") : t("detail.editor.config.save")}
        </Button>
        {save.isSuccess && !dirty && (
          <span style={s.savedNote}>{t("detail.editor.config.saved", { version: save.data.version })}</span>
        )}
      </div>
    </div>
  );
}
