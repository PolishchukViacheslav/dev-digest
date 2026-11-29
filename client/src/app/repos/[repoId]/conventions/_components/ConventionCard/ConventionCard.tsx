"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { ConventionCandidate, ConventionStatus } from "@devdigest/shared";
import { Badge, Button, Icon, ProgressBar, Textarea } from "@devdigest/ui";
import { useUpdateConvention } from "@/lib/hooks/useUpdateConvention";
import { githubBlobUrl } from "@/lib/github-urls";
import { useToast } from "@/lib/toast";
import { s } from "./styles";

interface Props {
  repoId: string;
  candidate: ConventionCandidate;
  repoFullName?: string;
  branch?: string;
}

/** `path:12` / `path:12-18`. */
function evidenceRef(c: ConventionCandidate): string {
  const { evidence_path: p, evidence_start_line: a, evidence_end_line: b } = c;
  if (a == null) return p;
  return b == null || b === a ? `${p}:${a}` : `${p}:${a}-${b}`;
}

export function ConventionCard({ repoId, candidate: c, repoFullName, branch }: Props) {
  const t = useTranslations("conventions.card");
  const toast = useToast();
  const update = useUpdateConvention(repoId);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(c.rule);

  const patch = (p: { status?: ConventionStatus; rule?: string }, after?: () => void) =>
    update.mutate(
      { id: c.id, patch: p },
      { onSuccess: after, onError: (e) => toast.error(`${t("updateFailed")}: ${e.message}`) },
    );
  // Clicking the active decision again puts the candidate back to pending.
  const decide = (status: ConventionStatus) => patch({ status: c.status === status ? "pending" : status });

  const ref = evidenceRef(c);
  const href =
    repoFullName && branch
      ? githubBlobUrl(
          repoFullName,
          branch,
          c.evidence_path,
          c.evidence_start_line ?? undefined,
          c.evidence_end_line ?? undefined,
        )
      : undefined;
  const pct = Math.round(c.confidence * 100);
  const style = c.status === "accepted" ? s.accepted : c.status === "rejected" ? s.rejected : s.card;

  return (
    <article style={style} aria-label={c.rule}>
      <div style={s.top}>
        <div style={{ flex: 1, minWidth: 0 }}>
          {editing ? (
            <div style={s.edit}>
              <Textarea value={draft} onChange={setDraft} rows={3} placeholder={t("ruleLabel")} />
              <div style={s.editActions}>
                <Button
                  kind="primary"
                  size="sm"
                  loading={update.isPending}
                  disabled={!draft.trim() || update.isPending}
                  onClick={() => patch({ rule: draft.trim() }, () => setEditing(false))}
                >
                  {t("save")}
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    setDraft(c.rule);
                    setEditing(false);
                  }}
                >
                  {t("cancel")}
                </Button>
              </div>
            </div>
          ) : (
            <p style={s.rule}>{c.rule}</p>
          )}
          <div style={s.tags}>
            {c.category && <Badge>{c.category}</Badge>}
            {c.status === "accepted" && (
              <Badge icon="Check" color="var(--success, #30a46c)">
                {t("accepted")}
              </Badge>
            )}
            {c.status === "rejected" && <Badge icon="X">{t("rejected")}</Badge>}
          </div>
        </div>
        <div style={s.buttons}>
          {!editing && (
            <Button size="sm" kind="ghost" onClick={() => setEditing(true)}>
              {t("edit")}
            </Button>
          )}
          <Button
            size="sm"
            kind={c.status === "accepted" ? "primary" : "secondary"}
            icon="Check"
            active={c.status === "accepted"}
            aria-pressed={c.status === "accepted"}
            disabled={update.isPending}
            onClick={() => decide("accepted")}
          >
            {c.status === "accepted" ? t("accepted") : t("accept")}
          </Button>
          <Button
            size="sm"
            kind={c.status === "rejected" ? "danger" : "secondary"}
            icon="X"
            aria-pressed={c.status === "rejected"}
            disabled={update.isPending}
            onClick={() => decide("rejected")}
          >
            {t("reject")}
          </Button>
        </div>
      </div>

      <div style={s.evidence}>
        {href ? (
          <a
            style={s.evidenceHead}
            href={href}
            target="_blank"
            rel="noreferrer"
            aria-label={t("openOnGithub", { ref })}
          >
            {ref}
            <Icon.ExternalLink size={12} />
          </a>
        ) : (
          <div style={s.evidenceHead}>{ref}</div>
        )}
        <pre style={s.snippet}>{c.evidence_snippet}</pre>
      </div>

      <div style={s.confidence}>
        <span>{t("confidence")}</span>
        <div style={s.bar}>
          <ProgressBar value={pct} />
        </div>
        <span>{t("confidencePct", { pct })}</span>
      </div>
    </article>
  );
}
