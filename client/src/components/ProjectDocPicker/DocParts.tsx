/* DocParts — the small pieces of a picker row: the tick box, the meta (type badge, tokens, Preview)
   and the detach button. Each is labelled with the document path so a row is addressable by it. */
"use client";

import { useTranslations } from "next-intl";
import { Badge, Checkbox } from "@devdigest/ui";
import type { ProjectDoc } from "@devdigest/shared";
import { DocTypeBadge } from "@/components/DocTypeBadge/DocTypeBadge";
import { s } from "./styles";

/** The attach checkbox, labelled with the path. */
export function DocCheck({
  path,
  checked,
  onChange,
}: {
  path: string;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <div style={s.check}>
      <Checkbox
        checked={checked}
        onChange={onChange}
        label={
          <span className="mono" style={s.path}>
            {path}
          </span>
        }
      />
    </div>
  );
}

/** Type badge, tokens (or why the document is unusable) and the Preview button. */
export function DocMeta({ doc, onPreview }: { doc: ProjectDoc; onPreview: () => void }) {
  const t = useTranslations("projectContext");
  return (
    <>
      <DocTypeBadge type={doc.type} />
      {doc.status === "ok" ? (
        doc.tokens !== null && <span style={s.meta}>{t("doc.tokens", { count: doc.tokens })}</span>
      ) : (
        <Badge color="var(--warn)" bg="var(--warn-bg)">
          {doc.status === "too_large" ? t("doc.tooLarge") : t("doc.unreadable")}
        </Badge>
      )}
      {doc.status === "ok" && <PreviewButton path={doc.path} onPreview={onPreview} />}
    </>
  );
}

export function PreviewButton({ path, onPreview }: { path: string; onPreview: () => void }) {
  const t = useTranslations("projectContext");
  return (
    <button
      type="button"
      aria-label={t("picker.previewLabel", { path })}
      onClick={onPreview}
      style={s.linkBtn}
    >
      {t("picker.preview")}
    </button>
  );
}

/** An attached path with nothing to tick: gone from the repo, or no longer readable. Only detach is left. */
export function DetachButton({ path, onDetach }: { path: string; onDetach: () => void }) {
  const t = useTranslations("projectContext");
  return (
    <button type="button" aria-label={t("picker.detachLabel", { path })} onClick={onDetach} style={s.linkBtn}>
      {t("picker.detach")}
    </button>
  );
}
