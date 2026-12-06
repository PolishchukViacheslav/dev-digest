/* FileCard — one collapsible file in the diff: header (path, +/- stat, comment
   count) and, when open, its parsed lines plus any outdated comments. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { PrFile } from "@/lib/types";
import type { FindingRecord } from "@devdigest/shared";
import { AUTO_EXPAND_MAX_LINES } from "../constants";
import { parsePatch, worstSeverity, type Line } from "../helpers";
import {
  buildThreads,
  keysForLine,
  partitionThreads,
  type CommentThread,
  type DiffCommentApi,
} from "../comments";
import { s, chevronFor, focusedCard } from "../styles";
import { CodeLine } from "../CodeLine/CodeLine";
import type { DiffFindingsApi, LineMarker } from "../findings";
import { OutdatedComments } from "../OutdatedComments";

/** Threads anchored to a given parsed line (RIGHT=new, LEFT=old). */
function threadsForLine(ln: Line, matched: Map<string, CommentThread[]>): CommentThread[] {
  if (matched.size === 0) return [];
  const out: CommentThread[] = [];
  for (const key of keysForLine(ln)) {
    const list = matched.get(key);
    if (list) out.push(...list);
  }
  return out;
}

/** Stable React key for a parsed line, unique within one file: add lines carry
 *  newNo, del lines oldNo, context lines both, and hunk headers differ by range. A
 *  CodeLine holds hover state and an unsent comment draft, so an index key would move
 *  the draft to another line when the patch changes. */
function lineKeyOf(ln: Line): string {
  return ln.kind === "hunk" ? `hunk:${ln.text}` : `${ln.kind}:${ln.oldNo ?? ""}:${ln.newNo ?? ""}`;
}

const NO_FINDINGS: FindingRecord[] = [];

export function FileCard({
  file,
  commenting,
  findings: findingsApi,
  focused = false,
  focusLine = null,
}: {
  file: PrFile;
  commenting?: DiffCommentApi;
  findings?: DiffFindingsApi;
  /** A deep link points at this file: start open, scroll to it, take keyboard focus. */
  focused?: boolean;
  /** New-side line to scroll to and highlight; null scrolls to the card. */
  focusLine?: number | null;
}) {
  const t = useTranslations("shell");
  const [open, setOpen] = React.useState(
    focused || (file.additions ?? 0) + (file.deletions ?? 0) <= AUTO_EXPAND_MAX_LINES
  );
  const [reveal, setReveal] = React.useState(0);
  const cardRef = React.useRef<HTMLDivElement>(null);
  const headerRef = React.useRef<HTMLButtonElement>(null);
  const lines = React.useMemo(() => parsePatch(file.patch), [file.patch]);
  const bodyId = React.useId();

  // A new target opens the card (also when the user had collapsed it) ...
  React.useEffect(() => {
    if (!focused) return;
    setOpen(true);
    setReveal((n) => n + 1);
  }, [focused, focusLine]);
  // ... and once the body is rendered, scrolls to the line (or the card) and focuses the header.
  // Collapsing afterwards does not re-run this: it is keyed on `reveal`, not on `open`.
  React.useEffect(() => {
    if (reveal === 0) return;
    const row = focusLine != null ? cardRef.current?.querySelector(`[data-new-line="${focusLine}"]`) : null;
    (row ?? cardRef.current)?.scrollIntoView({ block: "center" });
    headerRef.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new target re-reveals
  }, [reveal]);

  // Group this file's comments into threads, then split into ones we can anchor
  // to a rendered line vs. "outdated" (GitHub dropped the line / it's not here).
  const comments = commenting?.comments;
  const { matched, outdated } = React.useMemo(() => {
    if (!comments) return { matched: new Map<string, CommentThread[]>(), outdated: [] };
    const fileThreads = buildThreads(comments.filter((c) => c.path === file.path));
    const renderedKeys = new Set<string>();
    for (const ln of lines) for (const k of keysForLine(ln)) renderedKeys.add(k);
    return partitionThreads(fileThreads, renderedKeys);
  }, [comments, file.path, lines]);

  const fileFindings = findingsApi?.byFile.get(file.path) ?? NO_FINDINGS;
  const showFindings = !!findingsApi?.show && fileFindings.length > 0;
  // Anchor a finding to its start_line on the new side (RIGHT); the rest go to the end.
  const { findingsByLine, unanchored } = React.useMemo(() => {
    const byLine = new Map<number, FindingRecord[]>();
    const newLines = new Set<number>();
    for (const ln of lines) if (ln.kind !== "del" && ln.newNo != null) newLines.add(ln.newNo);
    const rest: FindingRecord[] = [];
    for (const f of fileFindings) {
      if (newLines.has(f.start_line)) {
        const list = byLine.get(f.start_line) ?? [];
        list.push(f);
        byLine.set(f.start_line, list);
      } else rest.push(f);
    }
    return { findingsByLine: byLine, unanchored: rest };
  }, [fileFindings, lines]);
  const severityLabel = findingsApi?.severityLabel;
  const markerByLine = React.useMemo(() => {
    const out = new Map<number, LineMarker>();
    if (!severityLabel) return out;
    for (const [line, list] of findingsByLine) {
      const severity = worstSeverity(list);
      if (severity) out.set(line, { severity, label: severityLabel(severity) });
    }
    return out;
  }, [findingsByLine, severityLabel]);

  const commentCount = commenting
    ? commenting.comments.filter((c) => c.path === file.path).length
    : 0;

  return (
    <div ref={cardRef} style={focused ? { ...s.fileCard, ...focusedCard } : s.fileCard}>
      <button
        ref={headerRef}
        type="button"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((o) => !o)}
        style={s.fileHeader}
      >
        <Icon.ChevronRight aria-hidden="true" size={13} style={chevronFor(open)} />
        <Icon.FileText aria-hidden="true" size={14} style={s.fileIcon} />
        <span className="mono" style={s.filePath}>
          {file.path}
          {fileFindings.length > 0 && (
            <span
              role="img"
              aria-label={t("diffViewer.hasFindings")}
              title={t("diffViewer.hasFindings")}
              style={{
                display: "inline-block",
                width: 7,
                height: 7,
                borderRadius: "50%",
                background: "var(--danger, #f85149)",
                marginLeft: 8,
                verticalAlign: "middle",
              }}
            />
          )}
        </span>
        <span className="mono tnum" style={s.fileStat}>
          <span style={s.addText}>+{file.additions}</span>{" "}
          <span style={s.delText}>−{file.deletions}</span>
        </span>
        {commentCount > 0 && (
          <span
            style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, color: "var(--text-muted)" }}
          >
            <Icon.MessageSquare aria-hidden="true" size={12} />
            {commentCount}
          </span>
        )}
      </button>
      {open && (
        <div id={bodyId} style={s.fileBody}>
          {lines.length === 0 ? (
            <div style={s.noDiff}>{t("diffViewer.noDiffText")}</div>
          ) : (
            lines.map((ln) => {
              const newLine = ln.kind !== "del" && ln.newNo != null ? ln.newNo : null;
              const lineFindings =
                showFindings && newLine != null ? findingsByLine.get(newLine) : undefined;
              return (
                <React.Fragment key={lineKeyOf(ln)}>
                  <CodeLine
                    ln={ln}
                    path={file.path}
                    threads={threadsForLine(ln, matched)}
                    commenting={commenting}
                    marker={newLine != null ? markerByLine.get(newLine) : undefined}
                    highlighted={focused && focusLine != null && newLine === focusLine}
                  />
                  {lineFindings?.map((f) => (
                    <div key={f.id} style={{ padding: "8px 12px 8px 48px" }}>
                      {findingsApi?.render(f)}
                    </div>
                  ))}
                </React.Fragment>
              );
            })
          )}
          {showFindings && unanchored.length > 0 && (
            <div style={{ padding: "8px 12px", borderTop: "1px solid var(--border)" }}>
              <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 6 }}>
                {t("diffViewer.findingsOutsideDiff")}
              </div>
              {unanchored.map((f) => (
                <div key={f.id} style={{ marginBottom: 8 }}>
                  {findingsApi?.render(f)}
                </div>
              ))}
            </div>
          )}
          {commenting?.showComments && <OutdatedComments threads={outdated} />}
        </div>
      )}
    </div>
  );
}
