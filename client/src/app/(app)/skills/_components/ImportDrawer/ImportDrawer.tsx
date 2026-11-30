/* ImportDrawer — import a skill from a .md or .zip file. The server parses the upload
   into a preview (nothing is saved); the user checks the name and body, and Save creates
   the skill, disabled, then opens it in the editor. */
"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, Drawer, FormField, Icon, TextInput } from "@devdigest/ui";
import { SkillTypeBadge } from "@/components/SkillTypeBadge";
import { useCreateSkill } from "@/lib/hooks/useCreateSkill";
import { usePreviewSkillImport } from "@/lib/hooks/usePreviewSkillImport";
import { routes } from "@/lib/routes";
import { useToast } from "@/lib/toast";
import { DEFAULT_SKILL_TAB } from "../../constants";
import { isValidSkillName, toSkillSlug } from "../../helpers";
import { s } from "./styles";

const DRAWER_WIDTH = 600;
const ACCEPTED_FILES = ".md,.zip";

export function ImportDrawer({ onClose }: { onClose: () => void }) {
  const t = useTranslations("skills");
  const router = useRouter();
  const toast = useToast();
  const importPreview = usePreviewSkillImport();
  const create = useCreateSkill();
  const fileId = React.useId();
  // The name the user typed; null = the slug derived from the imported title.
  const [nameDraft, setNameDraft] = React.useState<string | null>(null);

  const preview = importPreview.data;
  const name = nameDraft ?? (preview ? toSkillSlug(preview.name) : "");
  const nameValid = isValidSkillName(name);

  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setNameDraft(null);
    importPreview.mutate({ file });
  };

  const save = () => {
    if (!preview) return;
    create.mutate(
      {
        name: name.trim(),
        description: preview.description,
        type: preview.type,
        source: "imported_url",
        body: preview.body,
        // Untrusted content: off until someone vets it.
        enabled: false,
      },
      {
        onSuccess: (skill) => {
          toast.success(t("import.savedToast", { name: skill.name }));
          onClose();
          router.push(routes.skill(skill.id, { tab: DEFAULT_SKILL_TAB }));
        },
      },
    );
  };

  return (
    <Drawer
      width={DRAWER_WIDTH}
      title={t("import.title")}
      subtitle={t("import.subtitle")}
      onClose={onClose}
      footer={
        <div style={s.footer}>
          <Button kind="ghost" onClick={onClose}>
            {t("import.cancel")}
          </Button>
          <Button
            kind="primary"
            icon="Check"
            onClick={save}
            disabled={!preview || !nameValid || create.isPending}
          >
            {create.isPending ? t("import.saving") : t("import.save")}
          </Button>
        </div>
      }
    >
      <div style={s.fileField}>
        <label htmlFor={fileId} style={s.label}>
          {t("import.fileLabel")}
        </label>
        <input id={fileId} type="file" accept={ACCEPTED_FILES} onChange={onFile} style={s.fileInput} />
      </div>

      <div aria-live="polite">{importPreview.isPending && <p style={s.muted}>{t("import.reading")}</p>}</div>
      {importPreview.isError && (
        <p role="alert" style={s.error}>
          {t("drawer.importFailed")}: {importPreview.error.message}
        </p>
      )}

      {preview && (
        <>
          <FormField
            label={t("import.name")}
            required
            hint={
              nameValid ? (
                t("import.nameHint")
              ) : (
                <span style={s.inlineError}>{t("detail.editor.config.nameInvalid")}</span>
              )
            }
          >
            <TextInput value={name} onChange={setNameDraft} mono aria-invalid={!nameValid || undefined} />
          </FormField>
          <dl style={s.facts}>
            <dt style={s.term}>{t("import.type")}</dt>
            <dd style={s.detail}>
              <SkillTypeBadge type={preview.type} />
            </dd>
            {preview.description && (
              <>
                <dt style={s.term}>{t("import.description")}</dt>
                <dd style={s.detail}>{preview.description}</dd>
              </>
            )}
          </dl>
          <div style={s.sectionTitle}>{t("import.bodyPreview")}</div>
          <pre className="mono" style={s.body}>
            {preview.body}
          </pre>
          {preview.ignored_files.length > 0 && (
            <>
              <div style={s.sectionTitle}>{t("import.ignoredFiles")}</div>
              <ul className="mono" style={s.ignoredList}>
                {preview.ignored_files.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            </>
          )}
          <p style={s.notice}>
            <Icon.AlertTriangle aria-hidden="true" size={14} style={s.noticeIcon} />
            {t("import.disabledNotice")}
          </p>
        </>
      )}
    </Drawer>
  );
}
