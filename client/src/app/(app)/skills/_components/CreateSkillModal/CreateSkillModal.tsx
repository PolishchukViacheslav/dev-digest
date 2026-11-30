/* CreateSkillModal — write a skill from scratch (name, description, type, body). On save
   it opens the new skill in the editor. */
"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, FormField, Modal, SelectInput, TextInput, Textarea } from "@devdigest/ui";
import type { SkillType } from "@devdigest/shared";
import { useCreateSkill } from "@/lib/hooks/useCreateSkill";
import { routes } from "@/lib/routes";
import { DEFAULT_SKILL_TAB, DEFAULT_SKILL_TYPE, SKILL_TYPES } from "../../constants";
import { isValidSkillName } from "../../helpers";
import { s } from "./styles";

const MODAL_WIDTH = 640;

export function CreateSkillModal({ onClose }: { onClose: () => void }) {
  const t = useTranslations("skills");
  const router = useRouter();
  const create = useCreateSkill();
  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [type, setType] = React.useState<SkillType>(DEFAULT_SKILL_TYPE);
  const [body, setBody] = React.useState("");

  const nameValid = isValidSkillName(name);
  // Only complain once something was typed.
  const nameError = name.trim() !== "" && !nameValid;
  const canSubmit = nameValid && body.trim() !== "" && !create.isPending;
  const typeOptions = SKILL_TYPES.map((v) => ({ value: v, label: t(`listItem.type.${v}`) }));

  // A failure is reported by the global mutation error toast and the modal stays open.
  const submit = () =>
    create.mutate(
      { name: name.trim(), description: description.trim(), type, body, source: "manual" },
      {
        onSuccess: (skill) => {
          onClose();
          router.push(routes.skill(skill.id, { tab: DEFAULT_SKILL_TAB }));
        },
      },
    );

  return (
    <Modal
      width={MODAL_WIDTH}
      title={t("create.title")}
      subtitle={t("create.subtitle")}
      onClose={onClose}
      footer={
        <div style={s.footer}>
          <Button kind="ghost" onClick={onClose}>
            {t("create.cancel")}
          </Button>
          <Button kind="primary" icon="Plus" onClick={submit} disabled={!canSubmit}>
            {create.isPending ? t("create.creating") : t("create.create")}
          </Button>
        </div>
      }
    >
      <div style={s.body}>
        <FormField
          label={t("create.name")}
          required
          hint={
            nameError ? (
              <span style={s.error}>{t("detail.editor.config.nameInvalid")}</span>
            ) : (
              t("detail.editor.config.nameHint")
            )
          }
        >
          <TextInput
            value={name}
            onChange={setName}
            placeholder={t("create.namePlaceholder")}
            mono
            aria-invalid={nameError || undefined}
          />
        </FormField>
        <FormField label={t("create.description")}>
          <TextInput
            value={description}
            onChange={setDescription}
            placeholder={t("create.descriptionPlaceholder")}
          />
        </FormField>
        <FormField label={t("create.type")}>
          <SelectInput value={type} onChange={setType} options={typeOptions} />
        </FormField>
        <FormField label={t("create.body")} required>
          <Textarea
            value={body}
            onChange={setBody}
            rows={10}
            mono
            placeholder={t("create.bodyPlaceholder")}
          />
        </FormField>
      </div>
    </Modal>
  );
}
