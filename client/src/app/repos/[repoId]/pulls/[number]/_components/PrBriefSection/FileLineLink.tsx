"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { usePullDetail } from "@/lib/hooks/core";
import { diffHref } from "./helpers";
import { s } from "./styles";

interface FileLineLinkProps {
  prId: string;
  file: string;
  line: number | null;
}

/** A file (and line) reference: opens Files changed when the file is in this PR's diff, otherwise says it is not. */
export function FileLineLink({ prId, file, line }: FileLineLinkProps) {
  const t = useTranslations("brief");
  const pathname = usePathname() ?? "";
  const { data } = usePullDetail(prId);
  const [missingShown, setMissingShown] = useState(false);

  const label = line === null ? file : `${file}:${line}`;
  const aria = line === null ? t("fileRef.openFile", { file }) : t("fileRef.open", { file, line });
  // While the PR detail loads, assume the file is in the diff; the page handles an unknown file itself.
  const inDiff = !data || data.files.some((f) => f.path === file);

  if (inDiff) {
    return (
      <Link href={diffHref(pathname, file, line)} aria-label={aria} style={s.fileRef}>
        {label}
      </Link>
    );
  }

  return (
    <span style={s.fileRefGroup}>
      <button type="button" aria-label={aria} style={s.fileRefButton} onClick={() => setMissingShown(true)}>
        {label}
      </button>
      <span aria-live="polite" style={s.fileRefNote}>
        {missingShown ? t("fileRef.notInDiff") : null}
      </span>
    </span>
  );
}
