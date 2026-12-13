"use client";

import { useTranslations } from "next-intl";
import type { ReviewFocusItem } from "@devdigest/shared";
import { FileLineLink } from "./FileLineLink";
import { s } from "./styles";

interface ReviewFocusProps {
  prId: string;
  items: ReviewFocusItem[];
}

export function ReviewFocus({ prId, items }: ReviewFocusProps) {
  const t = useTranslations("brief");
  return (
    <div>
      <h4 style={s.blockTitle}>
        {t("focus.title")}
        {items.length > 0 && <span style={s.countBadge}>{items.length}</span>}
      </h4>
      {items.length === 0 ? (
        <span style={s.missing}>{t("noFocus")}</span>
      ) : (
        <ol style={s.list}>
          {items.map((item) => (
            <li key={`${item.file}:${item.line}`} style={s.focusRow}>
              <FileLineLink prId={prId} file={item.file} line={item.line} />
              <span style={s.focusReason}>{t("focus.reason", { reason: item.reason })}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
