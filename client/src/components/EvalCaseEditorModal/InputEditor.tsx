/* InputEditor — editable input of a manual case: the unified diff, the files read from its headers
   (read-only) and the PR title/description. Everything stays plain text. */
"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { FormField, Tabs, Textarea, TextInput } from "@devdigest/ui";
import { s } from "./styles";

const TAB_KEYS = ["diff", "files", "prMeta"] as const;
type TabKey = (typeof TAB_KEYS)[number];

/** Limits of EvalCaseInputDraft (the server rejects longer values). */
const PR_TITLE_MAX = 300;
const PR_DESCRIPTION_MAX = 4_000;

type InputEditorProps = {
  diff: string;
  prTitle: string;
  prDescription: string;
  files: string[];
  onDiffChange: (diff: string) => void;
  onPrTitleChange: (title: string) => void;
  onPrDescriptionChange: (description: string) => void;
};

export function InputEditor({
  diff,
  prTitle,
  prDescription,
  files,
  onDiffChange,
  onPrTitleChange,
  onPrDescriptionChange,
}: InputEditorProps) {
  const t = useTranslations("eval");
  const [tab, setTab] = useState<TabKey>("diff");
  const tabs = TAB_KEYS.map((key) => ({ key, label: t(`preview.tabs.${key}`) }));
  const noFiles = diff.trim().length > 0 && files.length === 0;

  return (
    <div>
      <Tabs tabs={tabs} value={tab} onChange={(k) => setTab(TAB_KEYS.find((key) => key === k) ?? "diff")} pad="0" />
      <div style={s.tabBody}>
        {tab === "diff" && (
          <>
            <Textarea
              mono
              rows={14}
              value={diff}
              onChange={onDiffChange}
              aria-label={t("editor.diffLabel")}
              placeholder={t("editor.diffPlaceholder")}
              spellCheck={false}
            />
            {noFiles && <p style={s.hint}>{t("editor.noFiles")}</p>}
          </>
        )}
        {tab === "files" && (
          <>
            {files.length > 0 ? (
              <ul className="mono" style={s.fileList}>
                {files.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            ) : (
              <p style={s.hint}>{t("editor.noFiles")}</p>
            )}
            <p style={s.muted}>{t("editor.filesHint")}</p>
          </>
        )}
        {tab === "prMeta" && (
          <>
            <FormField label={t("editor.prTitle")}>
              <TextInput value={prTitle} onChange={onPrTitleChange} maxLength={PR_TITLE_MAX} />
            </FormField>
            <FormField label={t("editor.prDescription")}>
              <Textarea value={prDescription} onChange={onPrDescriptionChange} rows={6} maxLength={PR_DESCRIPTION_MAX} />
            </FormField>
          </>
        )}
      </div>
    </div>
  );
}
